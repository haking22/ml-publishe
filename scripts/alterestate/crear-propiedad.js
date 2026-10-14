#!/usr/bin/env node
// Crea una propiedad en AlterEstate con los datos de Plusval, en la Chrome de la app.
// Uso: node scripts/alterestate/crear-propiedad.js <datos.json> [--port 9402] [--guardar]
// Sin --guardar solo llena el formulario y se detiene antes de guardar (simulación).
// Con --guardar pide escribir SI antes de guardar, porque crea un registro real.
const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config({ quiet: true, path: path.join(__dirname, '..', '..', '.env') });
const { connect, portFor } = require('../../src/browser/chrome');
const { startAnswers, nextAnswer, stopAnswers } = require('./respuestas');
const { shortenTitle } = require('./titulo');

const NEW_PROPERTY_URL = 'https://app.alterestate.com/properties/new';
// The owner (name and phone) comes from the data file or, failing that, from these variables of the local .env.
// The phone is required by AlterEstate for a new contact and is never written in the code.
const OWNER_ENV = { nombre: process.env.ALTERESTATE_OWNER_NAME, telefono: process.env.ALTERESTATE_OWNER_PHONE };
// Red Inmobiliaria is Sí for every property, sharing this share of the sale commission.
const COMISION_COMPARTIR = 50;

const args = process.argv.slice(2);
const flag = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const dataFile = args[0] && !args[0].startsWith('--') ? args[0] : null;
const PORT = Number(flag('--port') || portFor(1));
const SAVE = args.includes('--guardar');

// Maps the Plusval record to the form fields. Labels are the ones AlterEstate shows on the form.
function formFrom(p) {
  return {
    nombrePrivado: p.nombre,
    categoria: p.categoria,
    codigoInterno: String(p.codigo),
    nivel: String(p.nivel),
    habitaciones: String(p.habitaciones),
    banos: String(p.banos),
    medioBano: String(p.medioBano || 0),
    parqueos: String(p.parqueos),
    construccion: String(p.construccionM2),
    precio: String(p.precio),
    moneda: p.moneda,
    comisionVenta: String(p.comisionPct),
    titulo: shortenTitle(p.titulo),
    descripcionCorta: p.descripcionCorta,
    descripcionLarga: p.descripcionLarga,
    comisionCompartir: p.comisionCompartir ?? COMISION_COMPARTIR,
    estado: p.estado,
    ciudad: p.ciudad,
    sector: p.sector,
    propietario: p.propietario || OWNER_ENV.nombre,
    propietarioTelefono: String(p.propietarioTelefono || OWNER_ENV.telefono || '')
  };
}

// The label's for= points to the field's id; the label text is the only handle AlterEstate gives these fields.
async function fieldFor(page, label) {
  const id = await page.locator('label').filter({ hasText: label }).first().getAttribute('for', { timeout: 15000 });
  // The same id can appear twice (a hidden copy); only the visible one is the form field.
  const field = id ? page.locator('#' + id + ':visible').first() : page.getByLabel(label, { exact: false }).locator('visible=true').first();
  await field.waitFor({ state: 'visible', timeout: 15000 });
  return field;
}

// The Venta checkbox is labelled by its text, not by a for= id; click it and confirm it is ticked.
async function checkSale(page) {
  console.log('  - Venta');
  // Ticked only when its own label reads exactly "Venta"; a ticked box is never clicked again (that would untick it).
  const isTicked = () => page.evaluate(() => [...document.querySelectorAll('input[type=checkbox]')].some(c => c.checked && (c.closest('label')?.innerText || c.parentElement?.innerText || '').trim() === 'Venta'));
  if (await isTicked()) return;
  const text = page.getByText('Venta', { exact: true }).locator('visible=true').first();
  await text.click({ timeout: 15000 });
  if (!(await isTicked())) throw new Error('No pude marcar Venta');
}

// Location and owner are searchable boxes: type, then pick the match from the list.
async function searchPick(page, fieldName, text) {
  // These are react-select boxes with no accessible name: the first react-select input after the field's label is the one.
  const box = page.locator(`xpath=//label[contains(normalize-space(.), '${fieldName}')]/following::input[starts-with(@id, 'react-select')][1]`);
  await box.click({ timeout: 15000 });
  await page.keyboard.type(text, { delay: 40 });
  // Only the option with exactly this name is picked: "Santo Domingo" must not select "Santo Domingo Este".
  const option = page.getByRole('option', { name: text, exact: true }).locator('visible=true').first();
  await option.click({ timeout: 10000 }).catch(() => { throw new Error(`No encontré "${text}" en ${fieldName}`); });
}

async function fillLocation(page, data) {
  console.log('  - Ubicación');
  await searchPick(page, 'Estado / Provincia', data.estado);
  await searchPick(page, 'Ciudad / Delegación', data.ciudad);
  await searchPick(page, 'Sector / Barrio', data.sector);
}

// Creates the owner contact when the search finds nothing; the phone is required by AlterEstate.
// Returns true when a new contact dialog was filled and is still open, waiting for the confirmation.
async function fillOwner(page, data) {
  console.log('  - Propietario');
  // The owner box is the react-select inside the block of the 'landlords' label.
  const box = page.locator('label[for="landlords"]').locator('xpath=ancestor::div[.//input[starts-with(@id, "react-select")]][1]').locator('input[id^="react-select"]').first();
  await box.click({ timeout: 15000 });
  await page.keyboard.type(data.propietario, { delay: 40 });
  // An existing contact with this name is selected; the create option is used only when none exists.
  // The "Crear contacto: ..." entry also contains the name, so it is excluded here.
  const existing = page.getByRole('option').filter({ hasText: data.propietario }).filter({ hasNotText: 'Crear contacto' }).locator('visible=true').first();
  const found = await existing.waitFor({ state: 'visible', timeout: 6000 }).then(() => true).catch(() => false);
  if (found) {
    await existing.click({ timeout: 10000 });
    return false;
  }
  await page.getByText('Crear contacto: ' + data.propietario, { exact: false }).locator('visible=true').first().click({ timeout: 10000 });
  // The new-contact dialog is the only one open at this point, so its visible fields are found page-wide.
  const tipo = page.locator('select').filter({ has: page.locator('option', { hasText: 'Propietario' }) }).locator('visible=true').first();
  await tipo.selectOption({ label: 'Propietario' }).catch(() => console.log('    (no pude elegir el tipo Propietario; queda el que trae AlterEstate)'));
  await page.locator('input[type=tel]').locator('visible=true').first().fill(data.propietarioTelefono);
  // The dialog is NOT saved here: it is saved only after the SI confirmation, or closed in simulation.
  return true;
}

// Saves the new contact dialog (only after confirmation) or closes it (simulation / cancelled).
async function settleOwnerDialog(page, save) {
  const button = page.getByRole('button', { name: save ? 'Guardar' : 'Cancelar', exact: true }).locator('visible=true').last();
  if (save) await button.click({ timeout: 10000 });
  else await button.click({ timeout: 10000 }).catch(() => {});
}

// The long description is a rich-text editor under the heading "Descripción del Inmueble"; it takes typed text, not fill().
// Red Inmobiliaria defaults to Sí, which makes the shared commission required; the sale is listed without sharing it.
// Sí / No are radio buttons, each with its own label. With Sí, AlterEstate requires the commission to share.
async function setRedInmobiliaria(page, comisionCompartir) {
  console.log('  - Publicar en Red Inmobiliaria: Sí, compartir ' + comisionCompartir + '%');
  const si = page.locator('xpath=//*[contains(normalize-space(.), "Publicar en Red Inmobiliaria")]/following::label[normalize-space(.)="Si"][1]').first();
  await si.click({ timeout: 15000 });
  // The label's for= points at a radio here, so the text box is found by its name.
  console.log('  - Comisión a Compartir');
  await page.locator('input[name="share_comision"]').locator('visible=true').first().fill(String(comisionCompartir));
}

// Stops before saving when the form still has empty required fields, and names them.
async function requiredFieldsMissing(page) {
  return page.evaluate(() => [...document.querySelectorAll('input:invalid, select:invalid, textarea:invalid')]
    .filter(el => el.offsetParent !== null)
    .map(el => el.name || el.id || el.placeholder || el.tagName)
    .slice(0, 12));
}

async function fillLongDescription(page, text) {
  console.log('  - Descripción del Inmueble');
  const editor = page.locator(`xpath=//*[contains(normalize-space(.), 'Descripción del Inmueble')]/following::*[contains(@class, 'ProseMirror')][1]`);
  await editor.click({ timeout: 15000 });
  // Pasted in one go, as a paste into the editor: typing letter by letter was slow and could stall on long text.
  await page.evaluate(t => document.execCommand('insertText', false, t), text);
  const written = await editor.evaluate(e => e.innerText.trim().length);
  if (written < 20) throw new Error('No pude escribir la descripción en el editor');
}

async function fillText(page, label, value) {
  console.log('  - ' + label);
  const field = await fieldFor(page, label);
  await field.fill(value);
}

// AlterEstate uses native selects, so the option is chosen by its visible text.
async function pick(page, label, option) {
  console.log('  - ' + label);
  const field = await fieldFor(page, label);
  await field.selectOption({ label: option });
}

// The currency select has no label of its own; it is the select that offers USD.
async function pickCurrency(page, code) {
  console.log('  - Moneda');
  const select = page.locator('select').filter({ has: page.locator('option[value="' + code + '"]') }).locator('visible=true').first();
  await select.waitFor({ state: 'visible', timeout: 15000 });
  await select.selectOption(code);
}

async function main() {
  if (!dataFile) throw new Error('Uso: node scripts/alterestate/crear-propiedad.js <datos.json> [--guardar]');
  const data = formFrom(JSON.parse(fs.readFileSync(dataFile, 'utf8')));
  // Red Inmobiliaria is Sí by default in AlterEstate, and then the commission to share is required.
  if (!(Number(data.comisionCompartir) > 0)) throw new Error('Falta comisionCompartir (porcentaje a compartir con Red Inmobiliaria). No se abrió nada en AlterEstate.');
  if (!data.propietario || !data.propietarioTelefono) throw new Error('Falta el propietario: pon propietario y propietarioTelefono en el archivo de datos, o ALTERESTATE_OWNER_NAME y ALTERESTATE_OWNER_PHONE en .env. No se abrió nada en AlterEstate.');
  if (SAVE) startAnswers();
  const { browser, context } = await connect(PORT);
  const page = await context.newPage();
  try {
    await page.goto(NEW_PROPERTY_URL, { waitUntil: 'domcontentloaded', timeout: 45000 });

    await fillText(page, 'Nombre Privado', data.nombrePrivado);
    await pick(page, 'Categoría', data.categoria);
    await fillText(page, 'Código Interno', data.codigoInterno);
    await fillText(page, 'Nivel en el que se encuentra', data.nivel);
    await pick(page, 'Habitaciones', data.habitaciones);
    await pick(page, 'Baños', data.banos);
    await pick(page, 'Medio Baño', data.medioBano);
    await pick(page, 'Estacionamientos', data.parqueos);
    await fillText(page, 'Tamaño de Construcción', data.construccion);
    await checkSale(page);
    await fillText(page, 'Precio', data.precio);
    await pickCurrency(page, data.moneda);
    await fillText(page, 'Comisión por Venta', data.comisionVenta);
    await fillText(page, 'Título del anuncio', data.titulo);
    await fillText(page, 'Descripción Corta', data.descripcionCorta);

    await fillLocation(page, data);
    const ownerPending = await fillOwner(page, data);
    await fillLongDescription(page, data.descripcionLarga);
    await setRedInmobiliaria(page, data.comisionCompartir);

    console.log('Campos llenados. Ahora revisa el formulario en la Chrome de la app.');
    if (!SAVE) {
      if (ownerPending) await settleOwnerDialog(page, false);
      console.log('SIMULACIÓN: no se guardó nada. Usa --guardar para crear la propiedad.');
      return;
    }

    const answer = await nextAnswer('Esto crea una propiedad REAL en AlterEstate. Escribe SI para guardar: ');
    if (answer.trim() !== 'SI') {
      if (ownerPending) await settleOwnerDialog(page, false);
      console.log('Cancelado. No se guardó nada.');
      return;
    }
    const missing = await requiredFieldsMissing(page);
    if (missing.length) throw new Error('Faltan campos obligatorios, no se guardó nada: ' + missing.join(', '));
    // Only after the confirmation: the new owner contact first, then the property.
    if (ownerPending) await settleOwnerDialog(page, true);
    await page.getByRole('button', { name: 'Guardar', exact: true }).locator('visible=true').last().click();
    await page.waitForTimeout(5000);
    if (/\/properties\/new/.test(page.url())) {
      // Still on the form: AlterEstate refused the save. Report what it complains about.
      const errors = await page.evaluate(() => [...document.querySelectorAll('.invalid-feedback, .text-danger, [class*=error], [role=alert]')].map(e => e.innerText.trim()).filter(Boolean).slice(0, 12));
      throw new Error('AlterEstate no guardó la propiedad. Errores del formulario: ' + (errors.join(' | ') || 'ninguno visible'));
    }
    console.log('Propiedad guardada:', page.url());
  } finally {
    await page.close().catch(() => {});
    stopAnswers();
    // Disconnects Playwright only; the user's Chrome window stays open.
    await browser.close();
  }
}

main().catch(err => {
  console.error('Error:', err.message.split('\n')[0]);
  process.exit(1);
});
