const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');
const { connect } = require('./chrome');
const { readCrmImages } = require('./crm');
const { buildTitle } = require('../backend/services/title');
const { toPlainText } = require('../backend/services/scraper');
const { normalizeVideoUrl } = require('../backend/video-url');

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
// Fields the user set by hand before for this property type, and those applied during this publication.
let learnedFixes = [];
let appliedFixes = [];
// What the location section held right before it was confirmed, so a fix by the user can be learned.
let lastLocation = null;
// Set only by inspection scripts: called with (page, stepName) while a step is on screen.
let inspector = null;

// Playwright refuses to send more than 50 MB at once to a browser connected over CDP.
const MAX_TOTAL_PHOTO_BYTES = 45 * 1024 * 1024;
// Mercado Libre shows listing photos at this size or smaller; bigger files only cost upload bandwidth.
const MAX_PHOTO_SIDE = 1280;
const PHOTO_QUALITY = 80;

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

// The fields of a form section as the user sees them: text inputs, lists (choice), radio groups and checkboxes,
// each by its visible label. `invalid` marks what Mercado Libre flags as missing or wrong.
async function readTaskFields(page, task) {
  return page.evaluate(task => {
    const root = document.getElementById(task);
    if (!root) return [];
    const text = node => (node?.innerText || node?.textContent || '').replace(/\s+/g, ' ').trim();
    const byIds = (ids, skip) => String(ids || '').split(/\s+/).filter(id => id && id !== skip).map(id => text(document.getElementById(id))).filter(Boolean).join(' ');
    const labelOf = el => el.getAttribute('aria-label') || byIds(el.getAttribute('aria-labelledby'), el.id)
      || (el.id && text(document.querySelector(`label[for="${CSS.escape(el.id)}"]`))) || text(el.closest('label')) || el.getAttribute('placeholder') || '';
    const groupOf = el => {
      const group = el.closest('[role=radiogroup], fieldset');
      return group ? group.getAttribute('aria-label') || byIds(group.getAttribute('aria-labelledby')) || text(group.querySelector('legend')) : el.name || '';
    };
    // A list's button shows its value; its label is the form control's own <label>.
    const choiceLabel = el => el.getAttribute('aria-label') || text(el.closest('[class*="dropdown"], [class*="form-control"]')?.querySelector('label')) || byIds(el.getAttribute('aria-labelledby'), el.id);
    const visible = el => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
    const fields = [];
    const add = (kind, label, value, el) => {
      label = String(label || '').slice(0, 120);
      if (label) fields.push({ kind, label, value: String(value ?? '').slice(0, 200), invalid: el.getAttribute('aria-invalid') === 'true' });
    };
    for (const el of root.querySelectorAll('input, textarea')) {
      if (['hidden', 'file', 'submit', 'button'].includes(el.type)) continue;
      if (el.type === 'checkbox') add('check', labelOf(el), el.checked ? 'sí' : 'no', el);
      else if (el.type === 'radio') { if (el.checked) add('radio', groupOf(el), labelOf(el), el); }
      else if (visible(el)) add('text', labelOf(el), el.value, el);
    }
    for (const el of root.querySelectorAll('[role=radio][aria-checked="true"]')) add('radio', groupOf(el), labelOf(el) || text(el), el);
    for (const el of root.querySelectorAll('button[aria-haspopup], [role=combobox]:not(input)')) {
      if (visible(el)) add('choice', choiceLabel(el), text(el), el);
    }
    return fields;
  }, task);
}

// Only choices carry over to another property: typed text (title, price, areas) belongs to the property it was written for.
const LEARNABLE_KINDS = new Set(['choice', 'radio', 'check']);

// What the user changed in a section between the failure (`before`) and their Continuar (`after`).
function fieldChanges(before, after) {
  if (!Array.isArray(before) || !Array.isArray(after)) return [];
  const was = new Map(before.map(f => [`${f.kind}|${f.label}`, f.value]));
  return after
    .filter(f => LEARNABLE_KINDS.has(f.kind) && f.label && f.value && !/^(Elegir|Seleccionar|Escribe)/i.test(f.value))
    .filter(f => was.get(`${f.kind}|${f.label}`) !== f.value)
    .map(({ kind, label, value }) => ({ kind, label, value }));
}

// Sets one learned field in the section. Returns false when the field or the option is not there.
async function applyFix(page, task, fix) {
  const root = page.locator(`[id="${task}"]`);
  if (fix.kind === 'check') {
    const box = root.getByRole('checkbox', { name: fix.label }).first();
    if (!(await box.count())) return false;
    await box.setChecked(fix.value === 'sí', { force: true });
    return true;
  }
  if (fix.kind === 'radio') {
    const group = root.getByRole('radiogroup', { name: fix.label }).first();
    const radio = ((await group.count()) ? group : root).getByRole('radio', { name: fix.value, exact: true }).first();
    if (!(await radio.count())) return false;
    await radio.check({ force: true }).catch(() => radio.click());
    return true;
  }
  if (fix.kind === 'choice') {
    const trigger = root.getByRole('button', { name: fix.label }).or(root.getByRole('combobox', { name: fix.label })).first();
    if (!(await trigger.count())) return false;
    await trigger.click();
    const listId = await trigger.getAttribute('aria-controls');
    const option = (listId ? page.locator(`[id="${listId}"]`) : page).getByRole('option', { name: fix.value, exact: true }).first();
    await option.waitFor({ timeout: 3000 }).catch(() => {});
    if (!(await option.count())) {
      await page.keyboard.press('Escape');
      return false;
    }
    await option.click();
    await page.waitForTimeout(300);
    return true;
  }
  return false;
}

// When a section will not confirm, applies what the user set by hand for this property type before. True when something changed.
async function tryLearnedFixes(page, task) {
  const fixes = learnedFixes.filter(f => f.task === task);
  if (!fixes.length) return false;
  const now = await readTaskFields(page, task).catch(() => []);
  let changed = false;
  for (const fix of fixes) {
    if (now.some(f => f.kind === fix.kind && f.label === fix.label && f.value === fix.value)) continue;
    if (await applyFix(page, task, fix).catch(() => false)) {
      trace('learned fix applied', task, JSON.stringify(fix));
      appliedFixes.push(fix);
      changed = true;
    }
  }
  return changed;
}

async function confirmTask(page, task, label) {
  const btn = page.locator(`#task-footer__primary-button--${task}`);
  await btn.waitFor({ timeout: 15000 });
  for (let i = 0; i < 20 && await btn.isDisabled(); i++) await page.waitForTimeout(250);
  let disabled = await btn.isDisabled();
  if (disabled && await tryLearnedFixes(page, task)) disabled = await continueBlocked(page, task, 4000);
  trace('confirm', task, disabled ? 'continuar DISABLED' : 'continuar active, clicking', page.url().slice(0, 120));
  if (disabled) {
    // The section as it stood, so a fix the user makes in Chrome can be compared and learned.
    const fields = await readTaskFields(page, task).catch(() => []);
    const missing = [...new Set(fields.filter(f => f.invalid).map(f => f.label))];
    const what = missing.length ? `"${missing.join('", "')}"` : 'un dato que falta';
    const err = new StopError(`No se pudo confirmar "${label}": Mercado Libre pide ${what}. Complétalo en Chrome y pulsa Continuar: la app aprende lo que cambies.`);
    err.task = task;
    err.before = fields.map(({ kind, label, value }) => ({ kind, label, value }));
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
  await page.waitForTimeout(400);
  const options = (await dialog.innerText()).split('\n').map(s => s.trim()).filter(s => s && s !== 'Buscar' && s !== 'No hay resultados');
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
  await page.waitForTimeout(400);
  let options = await readDialogOptions(dialog);
  let pick = chooseOption(options, wanted);
  if (!pick && await search.count()) {
    await search.fill('');
    await page.waitForTimeout(400);
    options = await readDialogOptions(dialog);
    pick = chooseOption(options, wanted);
  }
  if (!pick) {
    await page.keyboard.press('Escape');
    lastChoice = { field: trigger.replace(/^#|-trigger$/g, ''), wanted, options };
    console.warn(`Sin "${wanted}" en ${trigger}. Opciones: ${options.join(', ')}`);
    return false;
  }
  await dialog.getByText(pick, { exact: true }).first().click();
  await page.waitForTimeout(600);
  trace('picked', trigger, pick);
  return pick;
}

// When the address does not give Mercado Libre the city or neighborhood, it asks for them in a "Necesitamos un dato más" dialog.
async function fillMissingLocation(page, property, learned = null) {
  const { sector, city } = property.location;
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
    const state = learned?.state || city;
    if (!(await pickLoose(page, '#state-trigger', state))) throw askUser('el estado', state);
  }
  if (await isEmpty('#city-trigger')) {
    asked = true;
    const mlCity = learned?.city || city;
    if (!(await pickLoose(page, '#city-trigger', mlCity))) throw askUser('la ciudad', mlCity);
  }
  // The neighborhood only when Mercado Libre still blocks Continuar: if Continuar is already enabled, leave it empty.
  if (await isEmpty('#neighborhood-trigger') && await continueBlocked(page, 'location_task')) {
    asked = true;
    const barrio = learned?.neighborhood || sector;
    if (!barrio || !(await pickLoose(page, '#neighborhood-trigger', barrio))) throw askUser('el barrio', barrio || '(Plusval no da sector)');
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

// The location as the form shows it: the address and the Estado, Ciudad and Barrio fields ("Escribe …" means empty).
async function readLocation(page) {
  const field = async selector => {
    const btn = page.locator(selector).first();
    if (!(await btn.count()) || !(await btn.isVisible().catch(() => false))) return null;
    const text = (await btn.innerText().catch(() => '')).trim();
    return text && !/^Escribe /i.test(text) ? text : null;
  };
  const address = (await page.getByPlaceholder(ADDRESS_PLACEHOLDER).inputValue().catch(() => '')).trim();
  return { address: address || null, state: await field('#state-trigger'), city: await field('#city-trigger'), neighborhood: await field('#neighborhood-trigger') };
}

// The user fixed Ubicación in Chrome: keep what they set and confirm it (the "Necesitamos un dato más" dialog and the section).
async function resumeLocation(page) {
  lastLocation = await readLocation(page);
  trace('location fixed by the user', JSON.stringify(lastLocation));
  await showExactAddress(page);
  if (!(await confirmLockedLocation(page))) {
    const err = new StopError('Ubicación sigue incompleta: Mercado Libre pide un dato que falta. Complétalo en Chrome y pulsa Continuar otra vez.');
    err.task = 'location_task';
    throw err;
  }
}

// True when Continuar stays disabled after the wait (8 s: slow neighborhood lists such as Gazcue unlock several seconds after the city).
async function continueBlocked(page, task, patienceMs = 8000) {
  const btn = page.locator(`#task-footer__primary-button--${task}`);
  if (!(await btn.count())) return false;
  for (let waited = 0; waited < patienceMs && await btn.isDisabled(); waited += 250) await page.waitForTimeout(250);
  return btn.isDisabled();
}

const NEW_LISTING_URL = 'https://www.mercadolibre.com.do/syi/core/list';

async function openNewListingUrl(page) {
  try {
    await page.goto(NEW_LISTING_URL, { waitUntil: 'domcontentloaded' });
  } catch (err) {
    if (!/ERR_ABORTED/.test(err.message)) throw err;
    // A blank tab sometimes gets every jump to the form aborted, for minutes, until it has loaded Mercado Libre once.
    trace('new listing aborted, loading the home page first');
    await page.goto('https://www.mercadolibre.com.do/', { waitUntil: 'domcontentloaded' });
    await page.goto(NEW_LISTING_URL, { waitUntil: 'domcontentloaded' });
  }
}

async function startNewListing(page) {
  await openNewListingUrl(page);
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

async function chooseCategory(page, property, timeout = undefined) {
  const category = categoryOf(property);
  await page.getByText(category, { exact: true }).first().click({ timeout });
  await page.getByText(property.operation || 'Venta', { exact: true }).first().click({ timeout });
  await page.getByRole('button', { name: 'Confirmar' }).click({ timeout });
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

// `chosenAddress` is the address the user picked or typed in the app after none matched: only that one is tried.
// `learned` is what the user set before for the same Plusval sector and city: tried first, then the usual search.
async function fillLocation(page, property, chosenAddress = null, learned = null) {
  const { sector, city } = property.location;
  const input = page.getByPlaceholder(ADDRESS_PLACEHOLDER);
  const options = page.locator('[role=listbox] li, [role=listbox] [role=option]');
  let suggestion = null;
  const seen = [];
  const wanted = chosenAddress || learned?.address || null;
  // The exact suggestion first; text the user typed only has to name it ("Res. Lucerna" finds "Residencial Lucerna, Santo Domingo Este").
  const exact = text => normalizeText(text) === normalizeText(wanted);
  const named = text => suggestionMatches(text, String(wanted).split(',')[0], city);
  const auto = text => suggestionMatches(text, sector, city);
  // Mercado Libre finds "Costa Verde" but not "Independencia - Costa Verde": search each part of the sector, most specific first.
  const parts = String(sector || '').split('-').map(p => p.trim()).filter(Boolean).reverse();
  const searches = [
    ...(wanted ? [wanted, wanted.split(',')[0].trim()].map(query => ({ query, tests: [exact, named] })) : []),
    ...(chosenAddress ? [] : [...parts, [sector, city].filter(Boolean).join(', '), city].map(query => ({ query, tests: [auto] })))
  ];
  for (const { query, tests } of searches.filter(s => s.query)) {
    await input.click();
    await input.fill('');
    await input.fill(query);
    try {
      await options.first().waitFor({ timeout: 6000 });
    } catch {
      continue;
    }
    const count = Math.min(await options.count(), 8);
    const texts = [];
    for (let i = 0; i < count; i++) texts.push((await options.nth(i).innerText()).trim());
    seen.push(...texts);
    for (const matches of tests) {
      if (!texts.some(matches)) continue;
      // The list can re-render and close between reading it and clicking. Re-read it and retry the same option
      // before searching again: moving on dropped a valid match whose click had only failed once.
      suggestion = await clickSuggestion(options, matches);
      if (suggestion) break;
    }
    if (suggestion) break;
  }
  if (!suggestion && chosenAddress) {
    const err = new StopError(`No pude seleccionar "${chosenAddress}" en Mercado Libre. Elígela en Chrome y pulsa Continuar.`);
    err.task = 'location_task';
    if (seen.length) err.choice = { field: 'dirección', wanted: chosenAddress, options: [...new Set(seen)] };
    throw err;
  }
  if (!suggestion) {
    const target = [sector, city].filter(Boolean).join(', ');
    const err = new StopError(seen.length
      ? `Mercado Libre sugirió direcciones, pero ninguna coincide con "${target}". Elige la correcta de la lista. Sugirió: ${[...new Set(seen)].slice(0, 5).join(' | ')}`
      : `Mercado Libre no sugirió ninguna dirección para "${target}". Escríbela en Chrome.`);
    err.task = 'location_task';
    if (seen.length) err.choice = { field: 'dirección', wanted: target, options: [...new Set(seen)] };
    throw err;
  }
  await page.waitForTimeout(1000);
  await inspector?.(page, 'Ubicación');

  const target = learned?.state && learned?.city ? [learned.state, learned.city] : LOCATION_FOR_CITY[city];
  if (target) {
    await pickFromDialog(page, '#state-trigger', target[0]);
    await pickFromDialog(page, '#city-trigger', target[1]);
  }
  // Confirming the "Necesitamos un dato más" dialog leaves the usual Continuar still to press.
  if (await fillMissingLocation(page, property, learned)) await confirmTask(page, 'location_task', 'Ubicación');
  await showExactAddress(page);
  lastLocation = await readLocation(page);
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
    if (steady >= 3) {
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
      await page.waitForTimeout(200);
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
          await page.getByRole('button', { name: group, exact: true }).first().click();
          opened.add(group);
          await page.waitForTimeout(500);
        }
      }
      if (await yes.count()) await yes.click();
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
  // Cleaned again here so a description saved before toPlainText merged accents also goes through.
  await description.fill(`${toPlainText(property.description)}\n\nID: ${property.id}`);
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
  await title.fill(toPlainText(buildTitle(property)).slice(0, 200));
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
  await page.waitForTimeout(250);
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
    await startNewListing(await conn.context.newPage());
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
  // Normalized again here so a Shorts link saved before the conversion existed is also published as watch?v=.
  property = { ...property, videoUrl: normalizeVideoUrl(userProfile?.video_url) || '' };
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
      page = await context.newPage();
    } catch (err) {
      await browser.close();
      throw err;
    }
  }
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
    'Categoría': async () => {
      let category;
      try {
        category = await chooseCategory(page, property, warmed ? 8000 : undefined);
      } catch (err) {
        if (!warmed) throw err;
        // A tab opened ahead can go stale while it waits: the category list shows but no longer answers. Reopen the form once.
        trace('warm tab stale, reopening the form', err.message.split('\n')[0]);
        await startNewListing(page);
        category = await chooseCategory(page, property);
      }
      steps.push(`Categoría: ${category} > ${property.operation || 'Venta'}`);
    },
    'Ubicación': async () => {
      try {
        steps.push(`Ubicación: ${await fillLocation(page, property, options.resume?.chosenAddress || null, learned)}`);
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
  // What the user set for this Plusval sector before; `locationFixed` says this time the user fixed Ubicación.
  const learned = options.learnedLocation || null;
  // Only a fix the user asked for is learned: a batch's automatic retry of Ubicación is not the user's answer.
  const locationFixed = !!options.userFix && options.resume?.stage === 'Ubicación' && (resumed || !!options.resume.chosenAddress);
  lastLocation = null;
  learnedFixes = Array.isArray(options.learnedFixes) ? options.learnedFixes : [];
  appliedFixes = [];
  // Fields the user changed by hand in Chrome to unlock the stopped section (Ubicación has its own memory).
  let fixed = [];
  const outcome = link => ({ published: true, steps, url: link, location: lastLocation, locationFixed, usedLearned: !!learned && !locationFixed,
    learnedFixes: fixed, usedFixes: appliedFixes });
  try {
    let next = 0;
    const resume = options.resume;
    if (resumed && pendingTasks(resume.stage, resume.task)) {
      lastChoice = null;
      await page.bringToFront();
      stage(resume.stage);
      if (resume.chosenAddress && resume.stage === 'Ubicación') {
        // The user picked or typed the address in the app: select it here and finish the location.
        steps.push(`Ubicación (elegida): ${await fillLocation(page, property, resume.chosenAddress, learned)}`);
      } else if (resume.stage === 'Ubicación' && options.userFix) {
        // The user fixed Ubicación in Chrome: confirm what they set and carry on with the rest of the form.
        await resumeLocation(page);
        steps.push('Ubicación (corregida en Chrome)');
      } else {
        // Read before confirming: Continuar closes the section.
        const [first] = pendingTasks(resume.stage, resume.task);
        const after = options.userFix && resume.before ? await readTaskFields(page, first).catch(() => null) : null;
        await resumeStage(page, property, phone, resume);
        if (after) fixed = fieldChanges(resume.before, after).map(f => ({ ...f, task: first }));
        if (fixed.length) trace('fix learned from the user', JSON.stringify(fixed));
        steps.push(`${resume.stage} (reanudado)`);
      }
      next = middle.indexOf(resume.stage) + 1;
    } else if (resumed && resume.stage === 'Publicando') {
      await page.bringToFront();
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
    return outcome(link);
  } catch (err) {
    await page.bringToFront().catch(() => {});
    // The click on Publicar can succeed even when the confirmation page loads late: count it as published, never retry it.
    if (currentStage === 'Publicando' && /congrats/.test(page.url())) {
      const link = await page.locator('a', { hasText: 'Ver publicación' }).first().getAttribute('href').catch(() => null);
      trace('published after late confirmation', page.url().slice(0, 120));
      return outcome(link);
    }
    const where = { stage: currentStage, task: err.task, form: formIdOf(page.url()), ...(err.before ? { before: err.before } : {}) };
    trace('failure', JSON.stringify({ where, error: err.message.split('\n')[0], kind: err instanceof StopError ? 'StopError' : 'Error', stack: String(err.stack || '').split('\n').slice(1, 3).join(' <- ').trim() }));
    // A captcha makes every later step time out; say what really happened and leave the tab open.
    if (/captcha/i.test(page.url())) {
      return { published: false, stopped: true, captcha: true, steps, resume: where, message: 'Mercado Libre pidió un captcha. Resuélvelo en la pestaña de Chrome que quedó abierta y vuelve a intentar.' };
    }
    if (err instanceof StopError) return { published: false, stopped: true, steps, resume: where, message: err.message, choice: err.choice };
    // A category page that failed has no form to review, and left open it would be taken as the next publication's warm tab.
    if (!where.form && /\/publicar-inmueble\/?(\?.*)?$/.test(page.url())) await page.close().catch(() => {});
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

module.exports = { LOCATION_FOR_CITY, ensureCategoryStep, publishProperty, readLocation, fieldChanges, prewarmListing, warmListingPage, pendingTasks, formIdOf, chooseOption, continueBlocked, suggestionMatches, deriveOptionalSpecs, deriveAmenitySwitches, deriveLandAccess, compressPhoto, photoCandidates, downloadPhotos, MAX_PHOTO_SIDE };
