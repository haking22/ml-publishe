const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');
const { connect, newBackgroundPage, showWindow, blockTrackers } = require('./chrome');
const { readCrmImages } = require('./crm');
const { buildTitle } = require('../backend/services/title');

const CATEGORY_FOR_TYPE = {
  Apartamento: 'Apartamentos', Penthouse: 'Apartamentos', Casa: 'Casas', Villa: 'Casas',
  Finca: 'Fincas', 'Local Comercial': 'Locales - Tiendas', Oficina: 'Oficinas', Solar: 'Solares'
};

// Plusval city -> Mercado Libre [Estado, Ciudad]. Cities not listed keep what the address suggestion set.
const LOCATION_FOR_CITY = {
  'Distrito Nacional': ['Distrito Nacional', 'Santo Domingo de Guzmán'],
  'Santo Domingo Oeste': ['Santo Domingo', 'Santo Domingo Oeste'],
  'Santo Domingo Este': ['Santo Domingo', 'Santo Domingo Este'],
  'Santo Domingo Norte': ['Santo Domingo', 'Santo Domingo Norte'],
  'Boca Chica': ['Santo Domingo', 'Boca Chica'],
  'Los Alcarrizos': ['Santo Domingo', 'Los Alcarrizos'],
  'Bavaro - Punta Cana': ['La Altagracia', 'Lagunas de Nisibón'],
  'La Altagracia': ['La Altagracia', 'Salvaleón de Higüey'],
  'San Fco. de Macoris': ['Duarte', 'San Francisco de Macorís']
};

const ADDRESS_PLACEHOLDER = 'Incluye calle, número, comuna y ciudad.';

class StopError extends Error {}

// Mercado Libre confirms each part of the form with its own "Continuar" button, identified by a task id.
const STAGE_TASKS = {
  'Ubicación': ['location_task'],
  'Fotos': ['picture_uploader_task'],
  'Características': ['secondary_tech_specs_task'],
  'Título y descripción': ['title_task', 'description_task'],
  'Precio y contacto': ['composited_prices_task', 'sellerContact_task']
};
const TASK_LABELS = {
  location_task: 'Ubicación',
  picture_uploader_task: 'Fotos',
  secondary_tech_specs_task: 'Características',
  title_task: 'Título',
  description_task: 'Descripción',
  video_task: 'Video',
  composited_prices_task: 'Precio',
  sellerContact_task: 'Contacto'
};

// The tasks still to confirm when a stage stopped at `task`. Null when the stage has no tasks to resume.
function pendingTasks(stage, task) {
  const tasks = STAGE_TASKS[stage];
  if (!tasks) return null;
  const at = tasks.indexOf(task);
  return tasks.slice(at < 0 ? 0 : at);
}

const trace = (...args) => { if (process.env.TRACE) console.log('[trace:publisher]', ...args); };

let lastChoice = null;
// Set only by inspection scripts: called with (page, stepName) while a step is on screen.
let inspector = null;

// Playwright refuses to send more than 50 MB at once to a browser connected over CDP.
const MAX_TOTAL_PHOTO_BYTES = 45 * 1024 * 1024;
// Mercado Libre shows listing photos at this size or smaller; bigger files only cost upload bandwidth.
const MAX_PHOTO_SIDE = 1280;
const PHOTO_QUALITY = 75;

// Returns a smaller JPEG, or the original bytes when the file is not a readable image.
async function compressPhoto(bytes) {
  try {
    return await sharp(bytes)
      .rotate()
      .resize({ width: MAX_PHOTO_SIDE, height: MAX_PHOTO_SIDE, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: PHOTO_QUALITY, mozjpeg: true })
      .toBuffer();
  } catch {
    return bytes;
  }
}

const PHOTO_CONCURRENCY = 4;

// Plusval keeps a "-full" file per photo; if one is missing, the "-thumb" of the same photo is better than no photo.
function photoCandidates(src) {
  const thumb = src.replace(/-full(\.\w+)$/, '-thumb$1');
  return thumb === src ? [src] : [src, thumb];
}

async function fetchPhoto(src) {
  for (const candidate of photoCandidates(src)) {
    try {
      const res = await fetch(candidate, { signal: AbortSignal.timeout(30000) });
      if (!res.ok) continue;
      const original = Buffer.from(await res.arrayBuffer());
      const bytes = await compressPhoto(original);
      return { src: candidate, bytes, recompressed: bytes !== original };
    } catch {
      // A photo that times out or fails is skipped; the listing goes up with the rest.
    }
  }
  return null;
}

async function downloadPhotos(images) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mlpub-'));
  const wanted = images.slice(0, 30);
  // Download and compress a few at a time, but keep the original order for the listing.
  const fetched = new Array(wanted.length).fill(null);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(PHOTO_CONCURRENCY, wanted.length) }, async () => {
    while (next < wanted.length) {
      const i = next++;
      fetched[i] = await fetchPhoto(wanted[i]);
    }
  }));

  const files = [];
  let total = 0;
  const cleanup = () => fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  for (const [i, photo] of fetched.entries()) {
    if (!photo || total + photo.bytes.length > MAX_TOTAL_PHOTO_BYTES) continue;
    try {
      // A compressed photo is always JPEG, so it gets a .jpg name whatever the source format was.
      const ext = photo.recompressed ? '.jpg' : (path.extname(new URL(photo.src).pathname) || '.jpg');
      const file = path.join(dir, `${String(i + 1).padStart(2, '0')}${ext}`);
      await fs.writeFile(file, photo.bytes);
      total += photo.bytes.length;
      files.push(file);
    } catch {
      // A photo that cannot be written is skipped like one that failed to download.
    }
  }
  // With no photo to upload, nothing will remove the folder later.
  if (!files.length) await cleanup();
  return files;
}

async function confirmTask(page, task, label) {
  const btn = page.locator(`#task-footer__primary-button--${task}`);
  await btn.waitFor({ timeout: 15000 });
  for (let i = 0; i < 20 && await btn.isDisabled(); i++) await page.waitForTimeout(250);
  const disabled = await btn.isDisabled();
  trace('confirm', task, disabled ? 'continuar DISABLED' : 'continuar active, clicking', page.url().slice(0, 120));
  if (disabled) {
    const err = new StopError(`No se pudo confirmar "${label}": Mercado Libre pide un dato que falta. Complétalo en Chrome.`);
    err.task = task;
    if (lastChoice?.options.length) err.choice = lastChoice;
    throw err;
  }
  await btn.click();
  await settled(btn);
}

// Waits for `locator` to disappear (the step closed or the dialog went away) instead of a fixed pause.
// Never longer than `max` ms, which is the pause it replaces, and never throws.
async function settled(locator, max = 1000) {
  await locator.waitFor({ state: 'hidden', timeout: max }).catch(() => {});
}

async function pickFromDialog(page, trigger, text) {
  const btn = page.locator(trigger);
  // Re-selecting the current state clears the city, so leave correct values alone.
  if ((await btn.innerText()).split('\n').map(s => s.trim()).includes(text)) return true;
  if (await btn.isDisabled()) return false;
  await btn.click();
  const dialog = page.locator(`[id="${await btn.getAttribute('aria-controls')}"]`);
  await dialog.waitFor();
  const search = dialog.locator('input').first();
  if (await search.count()) await search.fill(text);
  const match = dialog.getByText(text, { exact: true }).first();
  await match.waitFor({ timeout: 400 }).catch(() => {});
  if (await match.count()) {
    await match.click();
    await settled(dialog, 600);
    return true;
  }
  if (await search.count()) await search.fill('');
  const options = await settledOptions(dialog);
  if (options.length === 1) {
    await dialog.getByText(options[0], { exact: true }).first().click();
    await settled(dialog, 600);
    return true;
  }
  await page.keyboard.press('Escape');
  lastChoice = { field: trigger.replace(/^#|-trigger$/g, ''), wanted: text, options };
  console.warn(`Sin "${text}" en ${trigger}. Opciones: ${options.join(', ')}`);
  return false;
}

// Picks the option that names `wanted`: an exact match, then the closest one that starts with it or contains it.
function chooseOption(options, wanted) {
  const target = normalizeText(wanted);
  if (!target || !options.length) return null;
  const named = options.map(text => ({ text, norm: normalizeText(text) }));
  const closest = list => list.sort((a, b) => a.norm.length - b.norm.length)[0];
  const found = named.find(o => o.norm === target)
    || closest(named.filter(o => o.norm.startsWith(target)))
    || closest(named.filter(o => o.norm.includes(target)))
    || (named.length === 1 ? named[0] : null);
  return found ? found.text : null;
}

async function readDialogOptions(dialog) {
  return (await dialog.innerText()).split('\n').map(s => s.trim()).filter(s => s && s !== 'Buscar' && s !== 'No hay resultados');
}

// Reads a dialog's options once the list stops changing after typing (up to 400 ms, the fixed pause it replaces).
async function settledOptions(dialog, max = 400) {
  let last = null;
  for (let waited = 0; waited < max; waited += 100) {
    await dialog.page().waitForTimeout(100);
    const now = await readDialogOptions(dialog);
    if (last && now.join('\n') === last.join('\n')) return now;
    last = now;
  }
  return last || readDialogOptions(dialog);
}

// Like pickFromDialog, but the wanted text only has to name the option (Plusval says "Santiago", Mercado Libre lists "Santiago de los Caballeros").
async function pickLoose(page, trigger, wanted) {
  const btn = page.locator(trigger);
  for (let i = 0; i < 10 && await btn.isDisabled(); i++) await page.waitForTimeout(250);
  if (await btn.isDisabled()) {
    trace('field stays disabled', trigger, 'wanted', wanted);
    console.warn(`${trigger} sigue desactivado; Mercado Libre no deja elegir "${wanted}".`);
    return false;
  }
  await btn.click();
  const dialog = page.locator(`[id="${await btn.getAttribute('aria-controls')}"]`);
  await dialog.waitFor();
  const search = dialog.locator('input').first();
  if (await search.count()) await search.fill(wanted);
  let options = await settledOptions(dialog);
  let pick = chooseOption(options, wanted);
  if (!pick && await search.count()) {
    await search.fill('');
    options = await settledOptions(dialog);
    pick = chooseOption(options, wanted);
  }
  if (!pick) {
    await page.keyboard.press('Escape');
    lastChoice = { field: trigger.replace(/^#|-trigger$/g, ''), wanted, options };
    console.warn(`Sin "${wanted}" en ${trigger}. Opciones: ${options.join(', ')}`);
    return false;
  }
  await dialog.getByText(pick, { exact: true }).first().click();
  await settled(dialog, 600);
  trace('picked', trigger, pick);
  return pick;
}

// When the address does not give Mercado Libre the city or neighborhood, it asks for them in a "Necesitamos un dato más" dialog.
async function fillMissingLocation(page, property) {
  const { city } = property.location;
  const sector = mlSector(property.location.sector);
  const isEmpty = async trigger => {
    const btn = page.locator(trigger);
    return (await btn.count()) > 0 && await btn.isVisible().catch(() => false) && /^Escribe /i.test((await btn.innerText()).trim());
  };
  // Mercado Libre sometimes keeps these fields locked: leave the dialog open and ask the user to fill it in Chrome.
  const askUser = (what, wanted) => {
    const err = new StopError(`Mercado Libre no dejó elegir ${what} "${wanted}". Escríbelo en Chrome, confirma la ventana "Necesitamos un dato más" y pulsa "Continuar con esta propiedad".`);
    err.task = 'location_task';
    if (lastChoice?.options.length) err.choice = lastChoice;
    return err;
  };
  let asked = false;
  // The state comes first: with Estado empty, Mercado Libre keeps Ciudad and Barrio locked.
  if (await isEmpty('#state-trigger')) {
    asked = true;
    if (!(await pickLoose(page, '#state-trigger', city))) throw askUser('el estado', city);
  }
  if (await isEmpty('#city-trigger')) {
    asked = true;
    if (!(await pickLoose(page, '#city-trigger', city))) throw askUser('la ciudad', city);
  }
  // The neighborhood only when Mercado Libre still blocks Continuar: if Continuar is already enabled, leave it empty.
  if (await isEmpty('#neighborhood-trigger') && await continueBlocked(page, 'location_task')) {
    asked = true;
    if (!sector || !(await pickLoose(page, '#neighborhood-trigger', sector))) throw askUser('el barrio', sector || '(Plusval no da sector)');
  }
  return asked;
}

// After the photos are in, Ubicación's Confirmar usually unlocks; it can take a click for the
// "Necesitamos un dato más" dialog and another for the section. Returns false when it stays locked.
async function confirmLockedLocation(page) {
  const btn = page.locator('#task-footer__primary-button--location_task');
  for (let click = 0; click < 2; click++) {
    if (!(await btn.count())) return true;
    for (let waited = 0; waited < 10000 && await btn.isDisabled(); waited += 500) await page.waitForTimeout(500);
    if (await btn.isDisabled()) {
      trace('location still locked after photos', click);
      return click > 0;
    }
    await btn.click();
    await page.waitForTimeout(1500);
  }
  return true;
}

// True when Continuar stays disabled after the wait (8 s: slow neighborhood lists such as Gazcue unlock several seconds after the city).
async function continueBlocked(page, task, patienceMs = 8000) {
  const btn = page.locator(`#task-footer__primary-button--${task}`);
  if (!(await btn.count())) return false;
  for (let waited = 0; waited < patienceMs && await btn.isDisabled(); waited += 250) await page.waitForTimeout(250);
  return btn.isDisabled();
}

async function startNewListing(page) {
  await page.goto('https://www.mercadolibre.com.do/syi/core/list', { waitUntil: 'domcontentloaded' });
  const resume = page.getByText('Iniciar nueva publicación');
  const inmuebles = page.getByText('Inmuebles', { exact: true }).first();
  // Either the "start a new listing" prompt or the category list shows first; a login page shows neither.
  await Promise.race([resume.waitFor({ timeout: 1500 }), inmuebles.waitFor({ timeout: 1500 })]).catch(() => {});
  if (await resume.count()) {
    await resume.click();
    await inmuebles.waitFor({ timeout: 1000 }).catch(() => {});
  }
  if (page.url().includes('/login')) throw new StopError('La sesión de Mercado Libre expiró. Vuelve a entrar en Chrome.');
  await inmuebles.click();
  await page.waitForURL(/publicar-inmueble/, { timeout: 20000 });
}

const categoryOf = property => CATEGORY_FOR_TYPE[property.propertyType] || 'Otras Propiedades';

// A tab opened ahead of time can be stale: left mid-way (only the sale/rent options on screen) by an attempt that
// stopped. Every publication would then wait 30 s for a category that is not there, so it is trusted only when the
// first step is showing; otherwise it starts again like a new tab.
async function ensureCategoryStep(page, property, restart = startNewListing) {
  const showing = await page.getByText(categoryOf(property), { exact: true }).first().waitFor({ timeout: 2500 }).then(() => true, () => false);
  if (showing) return false;
  trace('stale warm tab, starting over', page.url().slice(0, 120));
  await restart(page);
  return true;
}

async function chooseCategory(page, property) {
  const category = categoryOf(property);
  await page.getByText(category, { exact: true }).first().click();
  await page.getByText(property.operation || 'Venta', { exact: true }).first().click();
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await page.waitForURL(/list-step-one/, { timeout: 20000 });
  await page.locator('#location_task').waitFor({ timeout: 5000 }).catch(() => {});
  return category;
}

const STOP_WORDS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'calle', 'av', 'avenida', 'sector', 'urb', 'urbanizacion']);

function normalizeText(text) {
  return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function keyTokens(text) {
  return normalizeText(text).split(' ').filter(t => t.length >= 3 && !STOP_WORDS.has(t));
}

// A suggestion matches when every meaningful word of the sector (or the city, if there is no sector)
// appears in it. Prefix matching tolerates abbreviations and accents.
function suggestionMatches(suggestion, sector, city) {
  // Plusval sectors look like "Independencia - Costa Verde": the most specific part (after the dash) is tried first.
  const parts = String(sector || '').split('-').map(p => p.trim()).filter(Boolean).reverse();
  const candidates = parts.length ? parts : [city];
  const words = normalizeText(suggestion).split(' ');
  return candidates.some(candidate => {
    const wanted = keyTokens(candidate);
    return wanted.length > 0 && wanted.every(t => words.some(w => w.startsWith(t) || (w.length >= 4 && t.startsWith(w))));
  });
}

// Clicks the first suggestion accepted by `matches`, re-reading the list when a click fails. Returns its text, or null.
async function clickSuggestion(options, matches, attempts = 3) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const count = Math.min(await options.count(), 8);
    for (let i = 0; i < count; i++) {
      const text = (await options.nth(i).innerText().catch(() => '')).trim();
      if (!matches(text)) continue;
      try {
        await options.nth(i).click({ timeout: 5000 });
        return text;
      } catch {
        break;
      }
    }
  }
  return null;
}

// Mercado Libre hides the exact address by default; the listings should show it.
async function showExactAddress(page) {
  const box = page.getByRole('checkbox', { name: /Ocultar dirección exacta/i });
  if (!(await box.count()) || !(await box.isChecked().catch(() => false))) return;
  await box.uncheck({ force: true }).catch(() => {});
  if (await box.isChecked().catch(() => false)) {
    await page.getByText('Ocultar dirección exacta', { exact: true }).first().click().catch(() => {});
  }
}

// Plusval and Mercado Libre name some sectors differently: search Mercado Libre's spelling.
const SECTOR_ALIASES = new Map([['arroyo hondo viejo', 'Viejo Arroyo Hondo']]);
function mlSector(sector) {
  if (!sector) return sector;
  const key = normalizeText(sector);
  for (const [from, to] of SECTOR_ALIASES) {
    if (key.includes(from)) return String(sector).replace(new RegExp(from.replace(/ /g, '\\s+'), 'i'), to);
  }
  return sector;
}

// `chosenAddress` is a suggestion the user picked in the app after none matched: select exactly that one.
async function fillLocation(page, property, chosenAddress = null) {
  const { city } = property.location;
  const sector = mlSector(property.location.sector);
  const input = page.getByPlaceholder(ADDRESS_PLACEHOLDER);
  const options = page.locator('[role=listbox] li, [role=listbox] [role=option]');
  let suggestion = null;
  const seen = [];
  // Mercado Libre finds "Costa Verde" but not "Independencia - Costa Verde": search each part of the sector, most specific first.
  const parts = String(sector || '').split('-').map(p => p.trim()).filter(Boolean).reverse();
  const matches = chosenAddress
    ? text => normalizeText(text) === normalizeText(chosenAddress)
    : text => suggestionMatches(text, sector, city);
  const queries = chosenAddress
    ? [chosenAddress, chosenAddress.split(',')[0].trim()]
    : [...parts, [sector, city].filter(Boolean).join(', '), city];
  for (const query of queries.filter(Boolean)) {
    await input.click();
    await input.fill('');
    await input.fill(query);
    try {
      await options.first().waitFor({ timeout: 4000 });
    } catch {
      continue;
    }
    const count = Math.min(await options.count(), 8);
    const texts = [];
    for (let i = 0; i < count; i++) texts.push((await options.nth(i).innerText()).trim());
    seen.push(...texts);
    if (texts.some(matches)) {
      // The list can re-render and close between reading it and clicking. Re-read it and retry the same option
      // before searching again: moving on dropped a valid match whose click had only failed once.
      suggestion = await clickSuggestion(options, matches);
      if (suggestion) break;
    }
  }
  if (!suggestion && chosenAddress) {
    throw new StopError(`No pude seleccionar "${chosenAddress}" en Mercado Libre. Elígela en Chrome y pulsa Continuar.`);
  }
  if (!suggestion) {
    const target = [sector, city].filter(Boolean).join(', ');
    const err = new StopError(seen.length
      ? `Mercado Libre sugirió direcciones, pero ninguna coincide con "${target}". Elige la correcta de la lista. Sugirió: ${[...new Set(seen)].slice(0, 5).join(' | ')}`
      : `Mercado Libre no sugirió ninguna dirección para "${target}". Escríbela en Chrome.`);
    if (seen.length) err.choice = { field: 'dirección', wanted: target, options: [...new Set(seen)] };
    throw err;
  }
  await settled(page.locator('[role=listbox]').first(), 500);
  await page.waitForFunction(() => {
    const b = document.querySelector('#state-trigger');
    return !b || !/^Escribe /i.test(b.innerText.trim());
  }, null, { timeout: 1000 }).catch(() => {});
  await inspector?.(page, 'Ubicación');

  const target = LOCATION_FOR_CITY[city];
  if (target) {
    await pickFromDialog(page, '#state-trigger', target[0]);
    await pickFromDialog(page, '#city-trigger', target[1]);
  }
  // Confirming the "Necesitamos un dato más" dialog leaves the usual Continuar still to press.
  if (await fillMissingLocation(page, property)) await confirmTask(page, 'location_task', 'Ubicación');
  await showExactAddress(page);
  await confirmTask(page, 'location_task', 'Ubicación');
  return suggestion;
}

// Mercado Libre keeps Continuar disabled and shows progress indicators while photos upload; poll until both are over.
async function waitForPhotosUploaded(page, timeoutMs = 120000) {
  const read = () => page.evaluate(() => {
    const input = document.querySelector('input[id^="input-omni-photo-uploader"]');
    let root = input;
    for (let k = 0; k < 10 && root && !root.querySelector('img'); k++) root = root.parentElement;
    const loaded = root ? [...root.querySelectorAll('img')].filter(i => i.complete && i.naturalWidth > 0).length : 0;
    const busy = root ? root.querySelectorAll('[role=progressbar],[class*=progress],[class*=spinner],[class*=loading]').length : 0;
    const btn = document.getElementById('task-footer__primary-button--picture_uploader_task');
    return { loaded, busy, enabled: !!btn && !btn.disabled };
  });
  const started = Date.now();
  let last = null, steady = 0;
  while (Date.now() - started < timeoutMs) {
    const now = await read();
    const done = now.enabled && now.busy === 0 && now.loaded > 0;
    steady = done && last && now.loaded === last.loaded ? steady + 1 : 0;
    if (steady >= 2) {
      trace('photos ready', JSON.stringify(now), `${((Date.now() - started) / 1000).toFixed(1)}s`);
      return now;
    }
    last = now;
    await page.waitForTimeout(250);
  }
  trace('photos wait timed out', JSON.stringify(last));
  return last;
}

async function uploadPhotos(page, property) {
  // A batch downloads the photos while the previous property publishes; they serve once, then are deleted below.
  let files = (await property.prefetchedPhotos?.catch(() => null)) || [];
  property.prefetchedPhotos = null;
  let crmError = null;
  if (!files.length) {
    // The public Plusval page is the first source; when it shows no photos, the CRM "Imágenes" tab is read instead.
    let images = property.images;
    if (!images?.length) {
      images = await readCrmImages(page.context(), property.id).catch(err => {
        trace('crm images failed', err.message);
        crmError = err.message;
        return [];
      });
      trace('photos from the CRM tab', images.length);
    }
    files = await downloadPhotos(images);
  }
  try {
    if (!files.length) {
      const why = crmError ? ` No se pudieron leer las fotos del CRM: ${crmError.split('\n')[0]}` : '';
      throw new StopError(`No se pudo descargar ninguna foto de Plusval. Revisa que la propiedad tenga fotos y vuelve a intentar.${why}`);
    }
    // Large photo sets can take over the 30 s default to hand over to the browser, but a real hand-over ends well
    // inside a minute: past that Chrome is stuck (7 photos once hung for 3 min), and the batch retries it.
    await page.locator('input[id^="input-omni-photo-uploader"]').setInputFiles(files, { timeout: 60000 });
  } finally {
    if (files.length) await fs.rm(path.dirname(files[0]), { recursive: true, force: true });
  }
  await waitForPhotosUploaded(page);
  const btn = page.locator('#task-footer__primary-button--picture_uploader_task');
  if (!(await btn.isDisabled())) {
    await btn.click();
    await settled(btn);
  }
  return files.length;
}

// Optional specs that can be read from the listing text. Anything Plusval does not state is left empty.
// Access road options for solares on Mercado Libre; the text must name one of them.
const LAND_ACCESS_WORDS = [['asfalto', 'Asfalto'], ['ripio', 'Ripio'], ['tierra', 'Tierra'], ['arena', 'Arena']];

function deriveLandAccess(text) {
  const t = normalizeText(text);
  const hit = LAND_ACCESS_WORDS.find(([word]) => new RegExp(`\\b${word}\\b`).test(t));
  return hit ? hit[1] : null;
}

function deriveOptionalSpecs(property) {
  const title = normalizeText(property.title);
  const text = normalizeText([property.title, property.description].join(' '));
  const numbers = {}, choices = {};
  if (property.propertyType === 'Solar') {
    // Mercado Libre asks for land in hectares; Plusval gives square meters.
    if (property.totalArea) numbers.TOTAL_AREA = Number((property.totalArea / 10000).toFixed(4));
    // Asfalto is the default access for solares; the listing text can name another one.
    choices.LAND_ACCESS = deriveLandAccess([property.title, property.description].join(' ')) || 'Asfalto';
    return { numbers, choices };
  }

  // Fincas also require the access road; without it Características never lets the form continue.
  if (property.propertyType === 'Finca') {
    choices.LAND_ACCESS = deriveLandAccess([property.title, property.description].join(' ')) || 'Asfalto';
  }
  if (property.propertyType === 'Apartamento') choices.APARTMENT_PROPERTY_SUBTYPE = 'Departamento';
  if (property.propertyType === 'Penthouse' || /\bpenthouse\b/.test(title)) choices.APARTMENT_PROPERTY_SUBTYPE = 'Penthhouse'; // Mercado Libre spells it this way
  if (/\bloft\b/.test(title)) choices.APARTMENT_PROPERTY_SUBTYPE = 'Loft';
  if (/\b(monoambiente|estudio)\b/.test(title)) choices.APARTMENT_PROPERTY_SUBTYPE = 'Monoambiente';
  if (/\bduplex\b/.test(title)) { choices.APARTMENT_PROPERTY_SUBTYPE = 'Dúplex'; numbers.FLOORS = 2; }
  if (/\btriplex\b/.test(title)) { choices.APARTMENT_PROPERTY_SUBTYPE = 'Tríplex'; numbers.FLOORS = 3; }

  if (/\ba estrenar\b/.test(text)) numbers.PROPERTY_AGE = 0;
  const floor = text.match(/\bpiso (\d{1,2})\b/);
  if (floor) numbers.UNIT_FLOOR = Number(floor[1]);
  if (/\bseguridad (las )?24 ?(h|horas)\b|\b24 horas de seguridad\b/.test(text)) choices.SECURITY_TYPE = '24 horas';
  return { numbers, choices };
}

async function fillOptionalSpecs(page, P, property) {
  const { numbers, choices } = deriveOptionalSpecs(property);
  for (const [id, value] of Object.entries(numbers)) {
    try {
      const input = page.locator(`#${P}-${id}`);
      if (!(await input.count()) || !(await input.isVisible())) continue;
      await input.click();
      await input.fill(String(value));
      await input.press('Tab');
    } catch (err) {
      console.warn(`Campo opcional ${id} omitido: ${err.message.split('\n')[0]}`);
    }
  }
  for (const [id, text] of Object.entries(choices)) {
    try {
      const trigger = page.locator(`[id="${P}-${id}-trigger"]`);
      if (!(await trigger.count()) || !(await trigger.isVisible())) continue;
      await trigger.click();
      const list = page.locator(`[id="${await trigger.getAttribute('aria-controls')}"]`);
      const option = list.getByText(text, { exact: true }).first();
      const loose = list.getByText(new RegExp(`^${text.slice(0, 4)}`, 'i')).first();
      if (await option.count()) await option.click();
      else if (await loose.count()) await loose.click();
      else await page.keyboard.press('Escape');
      await settled(list, 400);
    } catch (err) {
      console.warn(`Campo opcional ${id} omitido: ${err.message.split('\n')[0]}`);
      await page.keyboard.press('Escape').catch(() => {});
    }
  }
}

// Amenities Plusval lists, mapped to the Sí/No switches under "Otras características" (id, group on screen).
// Anything not listed stays unset; ambiguous names (lavandería, gas común con medidor) are left out on purpose.
const AMENITY_SWITCHES = [
  [/\bbalcon\b/, 'HAS_BALCONY', 'Ambientes'],
  [/\b(cuarto|habitacion|dependencia) de servicio\b/, 'HAS_MAID_ROOM', 'Ambientes'],
  [/\b(piscina|pool)\b/, 'HAS_SWIMMING_POOL', 'Ambientes'],
  [/\bjacuzzi\b/, 'HAS_JACUZZI', 'Ambientes'],
  [/\bterraza\b/, 'HAS_TERRACE', 'Ambientes'],
  [/\bjardin\b/, 'HAS_GARDEN', 'Ambientes'],
  [/\bpatio\b/, 'HAS_PATIO', 'Ambientes'],
  [/\b(parrilla|bbq|barbacoa)\b/, 'HAS_GRILL', 'Ambientes'],
  [/\b(vestidor|walking closet)\b/, 'HAS_DRESSING_ROOM', 'Ambientes'],
  [/^(?!.*walking).*\bclosets?\b/, 'HAS_CLOSETS', 'Ambientes'],
  [/\broof garden\b/, 'HAS_ROOF_GARDEN', 'Otros'],
  [/\b(gimnasio|gym)\b/, 'HAS_GYM', 'Comodidades y equipamiento'],
  [/\b(ascensor|elevador)\b/, 'HAS_LIFT', 'Comodidades y equipamiento'],
  [/\bsauna\b/, 'HAS_SAUNA', 'Comodidades y equipamiento'],
  [/\bchimenea\b/, 'HAS_INDOOR_FIREPLACE', 'Comodidades y equipamiento'],
  [/\b(recepcion|lobby)\b/, 'HAS_FRONT_DESK', 'Comodidades y equipamiento'],
  [/\barea de cine\b/, 'HAS_CINEMA_HALL', 'Comodidades y equipamiento'],
  [/\b(area de juegos infantiles|parque infantil)\b/, 'HAS_PLAYGROUND', 'Comodidades y equipamiento'],
  [/\b(area verde|areas verdes)\b/, 'WITH_GREEN_AREA', 'Comodidades y equipamiento'],
  [/\bcancha de tenis\b/, 'HAS_TENNIS_COURT', 'Comodidades y equipamiento'],
  [/\bcancha de (basquetbol|baloncesto|basket)\b/, 'HAS_BASKETBALL_COURT', 'Comodidades y equipamiento'],
  [/\bcancha de paddle\b/, 'HAS_PADDLE_COURT', 'Comodidades y equipamiento'],
  [/\bcanchas? de usos multiples\b/, 'HAS_MULTIPLE_USE_COURT', 'Comodidades y equipamiento'],
  [/\bcancha de futbol\b/, 'WITH_SOCCER_FIELD', 'Comodidades y equipamiento'],
  [/\bgas (comun|natural)\b/, 'HAS_NATURAL_GAS', 'Servicios'],
  [/\bcisterna\b/, 'HAS_CISTERN', 'Servicios'],
  [/\b(planta electrica|generador|grupo electrogeno)\b/, 'HAS_ELECTRIC_GENERATOR', 'Servicios'],
  [/^(?!.*(\bpre|instalacion)).*\baire acondicionado\b/, 'HAS_AIR_CONDITIONING', 'Servicios'],
  [/\bsalon de fiestas\b|\bsalon de eventos\b/, 'HAS_PARTY_ROOM', 'Espacios comunes'],
  [/\bsalon de usos multiples\b/, 'HAS_MULTIPURPOSE_ROOM', 'Espacios comunes'],
  [/\b(amoblado|amueblado)\b/, 'FURNISHED', 'Condiciones especiales'],
  [/\b(admite mascotas|pet friendly)\b/, 'IS_SUITABLE_FOR_PETS', 'Condiciones especiales']
];

// Unit features that Plusval only states in the description's "Distribución" list. Project-wide items (lobby, gas) stay out.
const DESCRIPTION_SWITCHES = [
  [/\b(walking closet|vestidor)\b/, 'HAS_DRESSING_ROOM', 'Ambientes'],
  [/\bcomedor\b/, 'HAS_DINNING_ROOM', 'Ambientes'],
  [/\barea de lavado\b/, 'HAS_LAUNDRY', 'Ambientes'],
  [/\b(bano de visitas|medio bano)\b/, 'HAS_HALF_BATH', 'Ambientes']
];

function deriveAmenitySwitches(property) {
  const found = new Map();
  const description = normalizeText(property.description);
  for (const [pattern, id, group] of DESCRIPTION_SWITCHES) if (pattern.test(description)) found.set(id, group);
  for (const name of property.amenities || []) {
    const text = normalizeText(name);
    for (const [pattern, id, group] of AMENITY_SWITCHES) if (pattern.test(text)) found.set(id, group);
  }
  // Plusval writes a half bath as x.5 (2.5 = 2 full + 1 half); Baños only takes the full ones.
  if (Number(property.bathrooms) % 1 === 0.5) found.set('HAS_HALF_BATH', 'Ambientes');
  return [...found].map(([id, group]) => ({ id, group }));
}

async function fillAmenitySwitches(page, property) {
  const opened = new Set();
  for (const { id, group } of deriveAmenitySwitches(property)) {
    try {
      const yes = page.locator(`label[for="${id}_yes"]`);
      if (!(await yes.count()) || !(await yes.isVisible())) {
        if (!opened.has(group)) {
          await page.getByRole('button', { name: group, exact: true }).first().click({ timeout: 3000 });
          opened.add(group);
          await yes.waitFor({ state: 'visible', timeout: 1000 }).catch(() => {});
        }
      }
      // An optional switch Mercado Libre shows but keeps unclickable (seen on Edificio) is skipped in 3 s, not the default 30.
      if (await yes.count()) await yes.click({ timeout: 3000 });
    } catch (err) {
      console.warn(`Característica ${id} omitida: ${err.message.split('\n')[0]}`);
    }
  }
}

async function fillSpecs(page, property) {
  const P = 'secondary_tech_specs_task';
  const known = property.propertyType === 'Solar' ? {} : {
    TOTAL_AREA: property.totalArea || property.coveredArea,
    COVERED_AREA: property.coveredArea,
    BEDROOMS: property.bedrooms,
    FULL_BATHROOMS: property.bathrooms != null ? Math.floor(property.bathrooms) : null,
    PARKING_LOTS: property.parking
  };
  await page.locator(`#${P}`).waitFor({ timeout: 15000 });
  await inspector?.(page, 'Características');
  const required = await page.$$eval(`[id^="${P}-"][id$="-container"]`, els =>
    els.filter(e => /\(requerido\)/.test(e.innerText)).map(e => e.id.replace(/^secondary_tech_specs_task-|-container$/g, '')));

  for (const id of new Set([...required, ...Object.keys(known).filter(k => known[k] != null)])) {
    const input = page.locator(`#${P}-${id}`);
    if (!(await input.count()) || !(await input.isVisible())) continue;
    await input.click();
    await input.fill(String(known[id] ?? 0));
    await input.press('Tab');
  }
  await fillOptionalSpecs(page, P, property);
  await fillAmenitySwitches(page, property);
  await confirmTask(page, P, 'Características');
}

async function goToPricing(page) {
  await page.getByText('Ir al siguiente paso').click();
  await page.waitForURL(/list-step-two/, { timeout: 20000 });
  await page.locator('input[id^="price__input"]').first().waitFor({ timeout: 3000 }).catch(() => {});
}

async function fillDescription(page, property) {
  const description = page.locator('#description_input');
  if (!(await description.isVisible().catch(() => false))) {
    await page.getByText('Descripción', { exact: true }).first().click();
    await description.waitFor({ timeout: 600 }).catch(() => {});
  }
  await inspector?.(page, 'Descripción');
  await description.fill(`${property.description}\n\nID: ${property.id}`);
  await confirmTask(page, 'description_task', 'Descripción');
  await fillVideo(page, property.videoUrl);
  await goToPricing(page);
}

// The profile's YouTube/Matterport link goes into every listing; without one the optional Video section stays closed.
async function fillVideo(page, url) {
  if (!url) return;
  const input = page.locator('#task-content-video_task input');
  if (!(await input.isVisible().catch(() => false))) {
    await page.getByText('Video', { exact: true }).first().click();
    await input.waitFor({ timeout: 600 }).catch(() => {});
  }
  await input.fill(url);
  await input.press('Tab');
  await inspector?.(page, 'Video');
  await confirmTask(page, 'video_task', 'Video');
}

async function fillText(page, property) {
  const title = page.locator('#title_input');
  await title.waitFor({ timeout: 15000 });
  await inspector?.(page, 'Título');
  await title.fill(buildTitle(property).slice(0, 200));
  await confirmTask(page, 'title_task', 'Título');
  await fillDescription(page, property);
}

async function fillPriceAndContact(page, property, phone) {
  await inspector?.(page, 'Precio y contacto');
  const trigger = page.locator('[id^="price__input-"][id$="-dropdown-trigger"]').first();
  await trigger.click();
  // aria-controls only exists once the menu is open.
  const listId = await trigger.getAttribute('aria-controls');
  const symbol = property.currency === 'USD' ? 'US$' : '$';
  await page.locator(`[id="${listId}"] [role=option]`).filter({ hasText: new RegExp(`^\\s*${symbol.replace('$', '\\$')}\\s*$`) }).click();
  await settled(page.locator(`[id="${listId}"]`), 400);
  const price = page.locator('input[aria-label="Precio"]');
  await price.click();
  await price.fill(String(Math.round(property.price || 0)));
  await price.press('Tab');
  await confirmTask(page, 'composited_prices_task', 'Precio');
  await fillContact(page, phone);
}

async function fillContact(page, phone) {
  for (const label of ['WhatsApp (obligatorio)', 'Teléfono']) {
    const input = page.locator(`input[aria-label="${label}"]`);
    await input.click();
    await input.fill(phone);
    await input.press('Tab');
  }
  await confirmTask(page, 'sellerContact_task', 'Contacto');
}

// The user fixed what was missing in the open Chrome tab: confirm where it stopped and finish that stage.
async function resumeStage(page, property, phone, resume) {
  const [first] = pendingTasks(resume.stage, resume.task);
  await confirmTask(page, first, TASK_LABELS[first]);
  if (first === 'title_task') await fillDescription(page, property);
  else if (first === 'description_task') { await fillVideo(page, property.videoUrl); await goToPricing(page); }
  else if (first === 'composited_prices_task') await fillContact(page, phone);
}

// Each listing form has its own id in the URL; resuming only in that tab avoids touching another listing's form.
function formIdOf(url) {
  return String(url).match(/publicar-inmueble\/([^/?#]+)/)?.[1] || null;
}

function findFormPage(context, formId) {
  if (!formId) return null;
  return context.pages().find(p => !p.isClosed() && formIdOf(p.url()) === formId) || null;
}

// The category page of a new listing, opened ahead of time by prewarmListing. Forms in progress have an id in their URL.
const warmListingPage = context => context.pages().find(p => !p.isClosed() && /\/publicar-inmueble\/?(\?.*)?$/.test(p.url())) || null;

// Opens the next new-listing page in a spare tab (Mercado Libre keeps each draft apart, so the current form is not touched).
// Best effort: a failure only means the next publication opens its own form as before.
async function prewarmListing(port) {
  let conn;
  try {
    conn = await connect(port);
    if (warmListingPage(conn.context)) return;
    const page = await newBackgroundPage(conn.browser, conn.context);
    await blockTrackers(page);
    await startNewListing(page);
  } catch (err) {
    trace('prewarm failed', err.message.split('\n')[0]);
  } finally {
    await conn?.browser.close().catch(() => {});
  }
}

const STAGES = ['Abriendo formulario', 'Categoría', 'Ubicación', 'Fotos', 'Características', 'Título y descripción', 'Precio y contacto', 'Publicando'];

async function publishProperty(property, onProgress = () => {}, userProfile = {}, port = undefined, options = {}) {
  inspector = options.inspect || null;
  const phone = String(userProfile?.phone || process.env.SELLER_PHONE || '').replace(/\D/g, '');
  if (!phone) throw new Error('Agrega tu celular en tu perfil antes de publicar.');
  property = { ...property, videoUrl: String(userProfile?.video_url || '') };
  // Without a price the listing would go up at $0: stop before opening any form.
  if (!(Number(property.price) > 0)) {
    return { published: false, stopped: true, steps: [], message: `Plusval no da precio para la propiedad ${property.id}. Agrégalo en Plusval; no se publica a $0.` };
  }

  const { browser, context } = await connect(port);
  let page = options.resume ? findFormPage(context, options.resume.form) : null;
  const resumed = !!page;
  // A batch opens the next form while the current one is still publishing: take that tab when it is ready.
  const warmed = !page && !!(page = warmListingPage(context));
  trace('start', JSON.stringify({ resume: options.resume || null, tabFound: resumed, openTabs: context.pages().length }));
  // A retry of "Publicando" without its tab may have published already: starting a new form could list it twice.
  if (options.resume?.stage === 'Publicando' && !page) {
    await browser.close();
    return { published: false, stopped: true, steps: [], resume: options.resume, message: 'No encuentro la pestaña de esta publicación. Revisa en Mercado Libre si ya se publicó: si está publicada, elige Continuar; si no, cierra su pestaña y vuelve a lanzarla.' };
  }
  if (!page) {
    try {
      page = await newBackgroundPage(browser, context);
    } catch (err) {
      await browser.close();
      throw err;
    }
  }
  await blockTrackers(page);
  const steps = [];
  let currentStage = 'Abriendo formulario';
  const stage = name => {
    currentStage = name;
    onProgress({ stage: name, index: STAGES.indexOf(name), total: STAGES.length });
  };
  // Mercado Libre sometimes keeps Ubicación locked (empty, disabled Barrio) until the photos are in.
  // Hold that error, upload the photos, and only then try Ubicación again.
  let lockedLocation = null;
  const runners = {
    'Categoría': async () => steps.push(`Categoría: ${await chooseCategory(page, property)} > ${property.operation || 'Venta'}`),
    'Ubicación': async () => {
      try {
        steps.push(`Ubicación: ${await fillLocation(page, property)}`);
      } catch (err) {
        if (!(err instanceof StopError) || err.task !== 'location_task') throw err;
        trace('location locked, uploading photos first');
        lockedLocation = err;
      }
    },
    'Fotos': async () => {
      steps.push(`Fotos: ${await uploadPhotos(page, property)}`);
      // Still locked after the photos: keep going; the final Publicar tells whether Mercado Libre accepts it.
      if (lockedLocation) steps.push(await confirmLockedLocation(page) ? 'Ubicación (después de las fotos)' : 'Ubicación sin confirmar');
    },
    'Características': async () => { await fillSpecs(page, property); steps.push('Características'); },
    'Título y descripción': async () => { await fillText(page, property); steps.push('Título y descripción'); },
    'Precio y contacto': async () => { await fillPriceAndContact(page, property, phone); steps.push('Precio y contacto'); }
  };
  const middle = Object.keys(runners);
  try {
    let next = 0;
    const resume = options.resume;
    if (resumed && pendingTasks(resume.stage, resume.task)) {
      lastChoice = null;
      // The user decided in the app; Chrome stays where it is.
      stage(resume.stage);
      if (resume.chosenAddress && resume.stage === 'Ubicación') {
        // The user picked one of Mercado Libre's suggestions in the app: select it here and finish the location.
        steps.push(`Ubicación (elegida): ${await fillLocation(page, property, resume.chosenAddress)}`);
      } else {
        await resumeStage(page, property, phone, resume);
        steps.push(`${resume.stage} (reanudado)`);
      }
      next = middle.indexOf(resume.stage) + 1;
    } else if (resumed && resume.stage === 'Publicando') {
      next = middle.length;
    } else {
      stage('Abriendo formulario');
      lastChoice = null;
      if (!warmed) await startNewListing(page);
      else await ensureCategoryStep(page, property);
    }
    for (const name of middle.slice(next)) {
      stage(name);
      await runners[name]();
    }

    if (options.dryRun) return { published: false, dryRun: true, steps };
    stage('Publicando');
    await page.locator('#navigation-button').click();
    await page.waitForURL(/congrats/, { timeout: 30000 });
    const link = await page.locator('a', { hasText: 'Ver publicación' }).first().getAttribute('href').catch(() => null);
    await page.close().catch(() => {});
    return { published: true, steps, url: link };
  } catch (err) {
    // A failure is the one moment the user has to look at the form: only then does its window come forward.
    await showWindow(page);
    // The click on Publicar can succeed even when the confirmation page loads late: count it as published, never retry it.
    if (currentStage === 'Publicando' && /congrats/.test(page.url())) {
      const link = await page.locator('a', { hasText: 'Ver publicación' }).first().getAttribute('href').catch(() => null);
      trace('published after late confirmation', page.url().slice(0, 120));
      return { published: true, steps, url: link };
    }
    const where = { stage: currentStage, task: err.task, form: formIdOf(page.url()) };
    trace('failure', JSON.stringify({ where, error: err.message.split('\n')[0], kind: err instanceof StopError ? 'StopError' : 'Error', stack: String(err.stack || '').split('\n').slice(1, 3).join(' <- ').trim() }));
    // A captcha makes every later step time out; say what really happened and leave the tab open.
    if (/captcha/i.test(page.url())) {
      return { published: false, stopped: true, captcha: true, steps, resume: where, message: 'Mercado Libre pidió un captcha. Resuélvelo en la pestaña de Chrome que quedó abierta y vuelve a intentar.' };
    }
    if (err instanceof StopError) return { published: false, stopped: true, steps, resume: where, message: err.message, choice: err.choice };
    console.error(`Publicación falló tras [${steps.join(' → ') || 'inicio'}]: ${err.message.split('\n')[0]}`);
    // Keep the real cause in the message: the generic text alone hides what failed (it was only in the server console).
    const cause = err.message.split('\n')[0].slice(0, 160);
    const failure = new Error(`No se pudo publicar. Revisa Chrome y vuelve a intentar. Causa: ${cause}`);
    failure.resume = where;
    throw failure;
  } finally {
    // Disconnects only; a tab that did not publish stays open for review.
    await browser.close();
  }
}

module.exports = { LOCATION_FOR_CITY, ensureCategoryStep, publishProperty, prewarmListing, warmListingPage, pendingTasks, formIdOf, chooseOption, continueBlocked, suggestionMatches, deriveOptionalSpecs, deriveAmenitySwitches, deriveLandAccess, compressPhoto, photoCandidates, downloadPhotos, MAX_PHOTO_SIDE };
