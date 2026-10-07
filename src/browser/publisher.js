const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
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
  'Los Alcarrizos': ['Santo Domingo', 'Los Alcarrizos']
};

const ADDRESS_PLACEHOLDER = 'Incluye calle, número, comuna y ciudad.';

class StopError extends Error {}

let lastChoice = null;

async function downloadPhotos(images) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mlpub-'));
  const files = [];
  for (const [i, src] of images.slice(0, 30).entries()) {
    const res = await fetch(src);
    if (!res.ok) continue;
    const file = path.join(dir, `${String(i + 1).padStart(2, '0')}${path.extname(new URL(src).pathname) || '.jpg'}`);
    await fs.writeFile(file, Buffer.from(await res.arrayBuffer()));
    files.push(file);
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

async function fillLocation(page, property) {
  const { sector, city } = property.location;
  const input = page.getByPlaceholder(ADDRESS_PLACEHOLDER);
  const option = page.locator('[role=listbox] li, [role=listbox] [role=option]').first();
  let suggestion = null;
  for (const query of [sector, [sector, city].filter(Boolean).join(', '), city].filter(Boolean)) {
    await input.click();
    await input.fill('');
    await input.pressSequentially(query, { delay: 60 });
    try {
      await option.waitFor({ timeout: 6000 });
      suggestion = (await option.innerText()).trim();
      await option.click();
      break;
    } catch {
      // try the next, broader query
    }
  }
  if (!suggestion) throw new StopError(`Mercado Libre no sugirió ninguna dirección para "${sector}, ${city}". Escríbela en Chrome.`);
  await page.waitForTimeout(3000);

  const target = LOCATION_FOR_CITY[city];
  if (target) {
    await pickFromDialog(page, '#state-trigger', target[0]);
    await pickFromDialog(page, '#city-trigger', target[1]);
  }
  if (sector) await pickFromDialog(page, '#neighborhood-trigger', sector).catch(() => false);
  await confirmTask(page, 'location_task', 'Ubicación');
  return suggestion;
}

async function uploadPhotos(page, property) {
  const files = await downloadPhotos(property.images);
  try {
    if (!files.length) throw new StopError('No se pudo descargar ninguna foto de Plusval.');
    await page.locator('input[id^="input-omni-photo-uploader"]').setInputFiles(files);
    await page.waitForTimeout(5000 + files.length * 1500);
  } finally {
    if (files.length) await fs.rm(path.dirname(files[0]), { recursive: true, force: true });
  }
  const btn = page.locator('#task-footer__primary-button--picture_uploader_task');
  if (!(await btn.isDisabled())) {
    await btn.click();
    await page.waitForTimeout(2500);
  }
  return files.length;
}

async function fillSpecs(page, property) {
  const P = 'secondary_tech_specs_task';
  const known = {
    TOTAL_AREA: property.totalArea || property.coveredArea,
    COVERED_AREA: property.coveredArea,
    BEDROOMS: property.bedrooms,
    FULL_BATHROOMS: property.bathrooms != null ? Math.floor(property.bathrooms) : null,
    PARKING_LOTS: property.parking
  };
  await page.locator(`#${P}`).waitFor({ timeout: 15000 });
  const required = await page.$$eval(`[id^="${P}-"][id$="-container"]`, els =>
    els.filter(e => /\(requerido\)/.test(e.innerText)).map(e => e.id.replace(/^secondary_tech_specs_task-|-container$/g, '')));

  for (const id of new Set([...required, ...Object.keys(known).filter(k => known[k] != null)])) {
    const input = page.locator(`#${P}-${id}`);
    if (!(await input.count()) || !(await input.isVisible())) continue;
    await input.click();
    await input.fill(String(known[id] ?? 0));
    await input.press('Tab');
  }
  await confirmTask(page, P, 'Características');
}

async function fillText(page, property) {
  const title = page.locator('#title_input');
  await title.waitFor({ timeout: 15000 });
  await title.fill(property.title.slice(0, 200));
  await confirmTask(page, 'title_task', 'Título');

  const description = page.locator('#description_input');
  if (!(await description.isVisible().catch(() => false))) {
    await page.getByText('Descripción', { exact: true }).first().click();
    await page.waitForTimeout(1500);
  }
  await description.fill(`${property.description}\n\nID: ${property.id}`);
  await confirmTask(page, 'description_task', 'Descripción');

  await page.getByText('Ir al siguiente paso').click();
  await page.waitForURL(/list-step-two/, { timeout: 20000 });
  await page.waitForTimeout(2500);
}

async function fillPriceAndContact(page, property, phone) {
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

async function publishProperty(property, onProgress = () => {}, userProfile = {}) {
  const phone = String(userProfile?.phone || process.env.SELLER_PHONE || '').replace(/\D/g, '');
  if (!phone) throw new Error('Configura tu número de teléfono en tu perfil para publicar (o SELLER_PHONE en .env)');

  const { browser, context } = await connect();
  const page = await context.newPage();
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

    stage('Publicando');
    await page.locator('#navigation-button').click();
    await page.waitForURL(/congrats/, { timeout: 30000 });
    const link = await page.locator('a', { hasText: 'Ver publicación' }).first().getAttribute('href').catch(() => null);
    return { published: true, steps, url: link };
  } catch (err) {
    await page.bringToFront().catch(() => {});
    if (err instanceof StopError) return { published: false, stopped: true, steps, message: err.message, choice: err.choice };
    throw new Error(`Falló después de: ${steps.join(' → ') || 'inicio'}. ${err.message.split('\n')[0]}`);
  } finally {
    // Disconnects only; the tab stays open for review.
    await browser.close();
  }
}

module.exports = { publishProperty };
