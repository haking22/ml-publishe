#!/usr/bin/env node
// Sube la imagen principal (portada) de una propiedad de Plusval a su ficha en AlterEstate, desde la Chrome de la app.
// Uso: node scripts/alterestate/subir-portada.js <id AlterEstate> <id Plusval> [--port 9402] [--guardar]
// Sin --guardar solo la sube a la pantalla. Con --guardar pide escribir SI antes de guardar.
const fs = require('node:fs/promises');
const path = require('node:path');
const { connect, portFor } = require('../../src/browser/chrome');
const { readCrmImages } = require('../../src/browser/crm');
const { downloadPhotos } = require('../../src/browser/publisher');
const { startAnswers, nextAnswer, stopAnswers } = require('./respuestas');

const args = process.argv.slice(2);
const flag = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const [alterId, plusvalId] = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
const PORT = Number(flag('--port') || portFor(1));
const SAVE = args.includes('--guardar');

// The cover is the single-image upload field: it takes one file and is not the gallery (which takes several).
async function markCover(page) {
  const found = await page.evaluate(() => {
    document.querySelectorAll('[data-mlpub-cover]').forEach(e => e.removeAttribute('data-mlpub-cover'));
    const input = [...document.querySelectorAll('input[type=file]')].find(i => !i.multiple && /image/.test(i.accept || ''));
    if (!input) return false;
    input.setAttribute('data-mlpub-cover', '');
    return true;
  });
  if (!found) throw new Error('No encontré el campo de la imagen de portada en AlterEstate');
  return page.locator('input[type=file][data-mlpub-cover]').first();
}

async function main() {
  if (!alterId || !plusvalId) throw new Error('Uso: node scripts/alterestate/subir-portada.js <id AlterEstate> <id Plusval> [--guardar]');
  if (SAVE) startAnswers();
  const { browser, context } = await connect(PORT);
  const page = await context.newPage();
  let files = [];
  try {
    const images = await readCrmImages(context, plusvalId);
    files = await downloadPhotos(images.slice(0, 1));
    if (!files.length) throw new Error('No se pudo descargar la foto principal de Plusval');
    await page.goto(`https://app.alterestate.com/properties/photos/${alterId}`, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.locator('input[type=file]').first().waitFor({ state: 'attached', timeout: 30000 });
    const input = await markCover(page);
    await input.setInputFiles(files[0], { timeout: 120000 });
    await page.waitForTimeout(8000);
    console.log('Portada subida a la pantalla');

    if (!SAVE) {
      console.log('SIMULACIÓN: la portada está en la pantalla pero no se guardó nada. Usa --guardar para guardarla.');
      return;
    }
    const answer = await nextAnswer(`Esto guarda la imagen principal de la propiedad ${alterId} en AlterEstate. Escribe SI para guardar: `);
    if (answer.trim() !== 'SI') {
      console.log('Cancelado. No se guardó nada.');
      return;
    }
    await page.getByRole('button', { name: /^Guardar/ }).locator('visible=true').last().click({ timeout: 15000 });
    await page.waitForTimeout(5000);
    console.log('Portada guardada en AlterEstate:', page.url());
  } finally {
    if (files.length) await fs.rm(path.dirname(files[0]), { recursive: true, force: true });
    await page.close().catch(() => {});
    stopAnswers();
    await browser.close();
  }
}

main().catch(err => {
  console.error('Error:', err.message.split('\n')[0]);
  process.exit(1);
});
