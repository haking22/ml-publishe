const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');
const { connect } = require('./chrome');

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
  'La Altagracia': ['La Altagracia', 'Salvaleón de Higüey']
};

const ADDRESS_PLACEHOLDER = 'Incluye calle, número, comuna y ciudad.';

class StopError extends Error {}

let lastChoice = null;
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

async function downloadPhotos(images) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mlpub-'));
  const files = [];
  let total = 0;
  for (const [i, src] of images.slice(0, 30).entries()) {
    try {
      const res = await fetch(src, { signal: AbortSignal.timeout(30000) });
      if (!res.ok) continue;
      const original = Buffer.from(await res.arrayBuffer());
      const bytes = await compressPhoto(original);
      if (total + bytes.length > MAX_TOTAL_PHOTO_BYTES) continue;
      // A compressed photo is always JPEG, so it gets a .jpg name whatever the source format was.
      const ext = bytes !== original ? '.jpg' : (path.extname(new URL(src).pathname) || '.jpg');
      const file = path.join(dir, `${String(i + 1).padStart(2, '0')}${ext}`);
      await fs.writeFile(file, bytes);
      total += bytes.length;
      files.push(file);
    } catch {
      // A photo that times out or fails is skipped; the listing goes up with the rest.
    }
  }
  return files;
}

async function confirmTask(page, task, label) {
  const btn = page.locator(`#task-footer__primary-button--${task}`);
  await btn.waitFor({ timeout: 15000 });
  for (let i = 0; i < 20 && await btn.isDisabled(); i++) await page.waitForTimeout(500);
  if (await btn.isDisabled()) {
    const err = new StopError(`No se pudo confirmar "${label}": Mercado Libre pide un dato que falta. Complétalo en Chrome.`);
    if (lastChoice?.options.length) err.choice = lastChoice;
    throw err;
  }
  await btn.click();
  await page.waitForTimeout(2500);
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
  if (await search.count()) await search.pressSequentially(text, { delay: 60 });
  await page.waitForTimeout(1200);
  const match = dialog.getByText(text, { exact: true }).first();
  if (await match.count()) {
    await match.click();
    await page.waitForTimeout(1500);
    return true;
  }
  if (await search.count()) await search.fill('');
  await page.waitForTimeout(1000);
  const options = (await dialog.innerText()).split('\n').map(s => s.trim()).filter(s => s && s !== 'Buscar' && s !== 'No hay resultados');
  if (options.length === 1) {
    await dialog.getByText(options[0], { exact: true }).first().click();
    await page.waitForTimeout(1500);
    return true;
  }
  await page.keyboard.press('Escape');
  lastChoice = { field: trigger.replace(/^#|-trigger$/g, ''), wanted: text, options };
  console.warn(`Sin "${text}" en ${trigger}. Opciones: ${options.join(', ')}`);
  return false;
}

async function startNewListing(page) {
  lastChoice = null;
  await page.goto('https://www.mercadolibre.com.do/syi/core/list', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);
  const resume = page.getByText('Iniciar nueva publicación');
  if (await resume.count()) {
    await resume.click();
    await page.waitForTimeout(3000);
  }
  if (page.url().includes('/login')) throw new StopError('La sesión de Mercado Libre expiró. Vuelve a entrar en Chrome.');
  await page.getByText('Inmuebles', { exact: true }).first().click();
  await page.waitForURL(/publicar-inmueble/, { timeout: 20000 });
  await page.waitForTimeout(2000);
}

async function chooseCategory(page, property) {
  const category = CATEGORY_FOR_TYPE[property.propertyType] || 'Otras Propiedades';
  await page.getByText(category, { exact: true }).first().click();
  await page.waitForTimeout(2000);
  await page.getByText(property.operation || 'Venta', { exact: true }).first().click();
  await page.waitForTimeout(2000);
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await page.waitForURL(/list-step-one/, { timeout: 20000 });
  await page.waitForTimeout(2500);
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

// Mercado Libre hides the exact address by default; the listings should show it.
async function showExactAddress(page) {
  const box = page.getByRole('checkbox', { name: /Ocultar dirección exacta/i });
  if (!(await box.count()) || !(await box.isChecked().catch(() => false))) return;
  await box.uncheck({ force: true }).catch(() => {});
  if (await box.isChecked().catch(() => false)) {
    await page.getByText('Ocultar dirección exacta', { exact: true }).first().click().catch(() => {});
  }
}

async function fillLocation(page, property) {
  const { sector, city } = property.location;
  const input = page.getByPlaceholder(ADDRESS_PLACEHOLDER);
  const options = page.locator('[role=listbox] li, [role=listbox] [role=option]');
  let suggestion = null;
  const seen = [];
  // Mercado Libre finds "Costa Verde" but not "Independencia - Costa Verde": search each part of the sector, most specific first.
  const parts = String(sector || '').split('-').map(p => p.trim()).filter(Boolean).reverse();
  for (const query of [...parts, [sector, city].filter(Boolean).join(', '), city].filter(Boolean)) {
    await input.click();
    await input.fill('');
    await input.pressSequentially(query, { delay: 60 });
    try {
      await options.first().waitFor({ timeout: 6000 });
    } catch {
      continue;
    }
    const count = Math.min(await options.count(), 8);
    const texts = [];
    for (let i = 0; i < count; i++) texts.push((await options.nth(i).innerText()).trim());
    seen.push(...texts);
    const match = texts.findIndex(t => suggestionMatches(t, sector, city));
    if (match >= 0) {
      suggestion = texts[match];
      await options.nth(match).click();
      break;
    }
  }
  if (!suggestion) {
    const target = [sector, city].filter(Boolean).join(', ');
    const err = new StopError(seen.length
      ? `Mercado Libre sugirió direcciones, pero ninguna coincide con "${target}". Elige la correcta en Chrome.`
      : `Mercado Libre no sugirió ninguna dirección para "${target}". Escríbela en Chrome.`);
    if (seen.length) err.choice = { field: 'dirección', wanted: target, options: [...new Set(seen)] };
    throw err;
  }
  await page.waitForTimeout(3000);
  await inspector?.(page, 'Ubicación');

  const target = LOCATION_FOR_CITY[city];
  if (target) {
    await pickFromDialog(page, '#state-trigger', target[0]);
    await pickFromDialog(page, '#city-trigger', target[1]);
  }
  await showExactAddress(page);
  await confirmTask(page, 'location_task', 'Ubicación');
  return suggestion;
}

async function uploadPhotos(page, property) {
  const files = await downloadPhotos(property.images);
  try {
    if (!files.length) throw new StopError('No se pudo descargar ninguna foto de Plusval. Revisa que la propiedad tenga fotos y vuelve a intentar.');
    // Large photo sets can take well over the 30 s default to hand over to the browser.
    await page.locator('input[id^="input-omni-photo-uploader"]').setInputFiles(files, { timeout: 180000 });
    await page.waitForTimeout(5000 + files.length * 1500);
  } finally {
    if (files.length) await fs.rm(path.dirname(files[0]), { recursive: true, force: true });
  }
  // Uploads can take a while on large photos; wait for the button instead of skipping it.
  const btn = page.locator('#task-footer__primary-button--picture_uploader_task');
  for (let i = 0; i < 120 && await btn.isDisabled(); i++) await page.waitForTimeout(1000);
  if (!(await btn.isDisabled())) {
    await btn.click();
    await page.waitForTimeout(2500);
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
      await page.waitForTimeout(400);
    } catch (err) {
      console.warn(`Campo opcional ${id} omitido: ${err.message.split('\n')[0]}`);
      await page.keyboard.press('Escape').catch(() => {});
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
  await confirmTask(page, P, 'Características');
}

async function fillText(page, property) {
  const title = page.locator('#title_input');
  await title.waitFor({ timeout: 15000 });
  await inspector?.(page, 'Título');
  await title.fill(property.title.slice(0, 200));
  await confirmTask(page, 'title_task', 'Título');

  const description = page.locator('#description_input');
  if (!(await description.isVisible().catch(() => false))) {
    await page.getByText('Descripción', { exact: true }).first().click();
    await page.waitForTimeout(1500);
  }
  await inspector?.(page, 'Descripción');
  await description.fill(`${property.description}\n\nID: ${property.id}`);
  await confirmTask(page, 'description_task', 'Descripción');

  await page.getByText('Ir al siguiente paso').click();
  await page.waitForURL(/list-step-two/, { timeout: 20000 });
  await page.waitForTimeout(2500);
}

async function fillPriceAndContact(page, property, phone) {
  await inspector?.(page, 'Precio y contacto');
  const trigger = page.locator('[id^="price__input-"][id$="-dropdown-trigger"]').first();
  await trigger.click();
  // aria-controls only exists once the menu is open.
  const listId = await trigger.getAttribute('aria-controls');
  const symbol = property.currency === 'USD' ? 'US$' : '$';
  await page.locator(`[id="${listId}"] [role=option]`).filter({ hasText: new RegExp(`^\\s*${symbol.replace('$', '\\$')}\\s*$`) }).click();
  await page.waitForTimeout(800);
  const price = page.locator('input[aria-label="Precio"]');
  await price.click();
  await price.fill(String(Math.round(property.price || 0)));
  await price.press('Tab');
  await confirmTask(page, 'composited_prices_task', 'Precio');

  for (const label of ['WhatsApp (obligatorio)', 'Teléfono']) {
    const input = page.locator(`input[aria-label="${label}"]`);
    await input.click();
    await input.fill(phone);
    await input.press('Tab');
  }
  await confirmTask(page, 'sellerContact_task', 'Contacto');
}

const STAGES = ['Abriendo formulario', 'Categoría', 'Ubicación', 'Fotos', 'Características', 'Título y descripción', 'Precio y contacto', 'Publicando'];

async function publishProperty(property, onProgress = () => {}, userProfile = {}, port = undefined, options = {}) {
  inspector = options.inspect || null;
  const phone = String(userProfile?.phone || process.env.SELLER_PHONE || '').replace(/\D/g, '');
  if (!phone) throw new Error('Agrega tu celular en tu perfil antes de publicar.');

  const { browser, context } = await connect(port);
  let page;
  try {
    page = await context.newPage();
  } catch (err) {
    await browser.close();
    throw err;
  }
  const steps = [];
  const stage = name => onProgress({ stage: name, index: STAGES.indexOf(name), total: STAGES.length });
  try {
    stage('Abriendo formulario');
    await startNewListing(page);
    stage('Categoría');
    steps.push(`Categoría: ${await chooseCategory(page, property)} > ${property.operation || 'Venta'}`);
    stage('Ubicación');
    steps.push(`Ubicación: ${await fillLocation(page, property)}`);
    stage('Fotos');
    steps.push(`Fotos: ${await uploadPhotos(page, property)}`);
    stage('Características');
    await fillSpecs(page, property);
    steps.push('Características');
    stage('Título y descripción');
    await fillText(page, property);
    steps.push('Título y descripción');
    stage('Precio y contacto');
    await fillPriceAndContact(page, property, phone);
    steps.push('Precio y contacto');

    if (options.dryRun) return { published: false, dryRun: true, steps };
    stage('Publicando');
    await page.locator('#navigation-button').click();
    await page.waitForURL(/congrats/, { timeout: 30000 });
    const link = await page.locator('a', { hasText: 'Ver publicación' }).first().getAttribute('href').catch(() => null);
    await page.close().catch(() => {});
    return { published: true, steps, url: link };
  } catch (err) {
    await page.bringToFront().catch(() => {});
    // A captcha makes every later step time out; say what really happened and leave the tab open.
    if (/captcha/i.test(page.url())) {
      return { published: false, stopped: true, captcha: true, steps, message: 'Mercado Libre pidió un captcha. Resuélvelo en la pestaña de Chrome que quedó abierta y vuelve a intentar.' };
    }
    if (err instanceof StopError) return { published: false, stopped: true, steps, message: err.message, choice: err.choice };
    console.error(`Publicación falló tras [${steps.join(' → ') || 'inicio'}]: ${err.message.split('\n')[0]}`);
    throw new Error('No se pudo publicar. Revisa Chrome y vuelve a intentar.');
  } finally {
    // Disconnects only; a tab that did not publish stays open for review.
    await browser.close();
  }
}

module.exports = { publishProperty, suggestionMatches, deriveOptionalSpecs, deriveLandAccess, compressPhoto, MAX_PHOTO_SIDE };
