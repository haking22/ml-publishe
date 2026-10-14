#!/usr/bin/env node
// Sube las fotos de una propiedad de Plusval a la galería de su ficha en AlterEstate, desde la Chrome de la app.
// Uso: node scripts/alterestate/subir-fotos.js <id AlterEstate> <id Plusval> [--port 9402] [--guardar]
// Sin --guardar solo sube las fotos a la pantalla y se detiene antes de guardar (simulación).
// Con --guardar pide escribir SI antes de guardar, porque cambia un registro real.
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

function photosUrl(id) {
  return `https://app.alterestate.com/properties/photos/${id}`;
}

// The page has three file inputs (cover, gallery, private documents). Only the gallery's is used,
// so it is marked on its own section and found from there.
async function markGallery(page) {
  const found = await page.evaluate(() => {
    document.querySelectorAll('[data-mlpub-gallery]').forEach(e => e.removeAttribute('data-mlpub-gallery'));
    // The page has three file inputs: cover (one image), gallery (several images) and documents (any file).
    // The gallery is the one that takes several images.
    const input = [...document.querySelectorAll('input[type=file]')].find(i => i.multiple && /image/.test(i.accept || ''));
    if (!input) return false;
    input.setAttribute('data-mlpub-gallery', '');
    return true;
  });
  if (!found) throw new Error('No encontré la galería de fotos en AlterEstate');
  return page.locator('input[type=file][data-mlpub-gallery]').first();
}

// Counts the photos shown in the gallery only, and waits until none is still uploading.
async function waitForPhotos(page, expected, timeoutMs = 180000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const state = await page.evaluate(() => {
      // The gallery's images are the ones that come after its input in the page (before the documents section).
      const input = document.querySelector('input[type=file][data-mlpub-gallery]');
      if (!input) return { shown: 0, busy: 0 };
      // Everything from the gallery input up to the documents input (the next file input) belongs to the gallery.
      const after = [...document.querySelectorAll('input[type=file]')].find(i => i !== input && input.compareDocumentPosition(i) & Node.DOCUMENT_POSITION_FOLLOWING);
      const inGallery = el => (input.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) && (!after || (after.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING));
      const images = [...document.querySelectorAll('img')].filter(inGallery);
      const busy = [...document.querySelectorAll('[role=progressbar],[class*=progress],[class*=spinner],[class*=loading]')].filter(inGallery).length;
      return { shown: images.filter(i => i.complete && i.naturalWidth > 0).length, busy };
    });
    if (state.shown >= expected && state.busy === 0) return state.shown;
    await page.waitForTimeout(500);
  }
  return null;
}

async function main() {
  if (!alterId || !plusvalId) throw new Error('Uso: node scripts/alterestate/subir-fotos.js <id AlterEstate> <id Plusval> [--guardar]');
  if (SAVE) startAnswers();
  const { browser, context } = await connect(PORT);
  const page = await context.newPage();
  let files = [];
  try {
    const images = await readCrmImages(context, plusvalId);
    if (!images.length) throw new Error(`Plusval no tiene fotos para la propiedad ${plusvalId}`);
    files = await downloadPhotos(images);
    if (!files.length) throw new Error('No se pudo descargar ninguna foto de Plusval');
    console.log(`Fotos descargadas: ${files.length} de ${images.length}`);

    await page.goto(photosUrl(alterId), { waitUntil: 'domcontentloaded', timeout: 45000 });
    // The upload fields appear after the page's own scripts run, so the gallery is searched only once they are there.
    await page.locator('input[type=file]').first().waitFor({ state: 'attached', timeout: 30000 });
    const input = await markGallery(page);
    await input.setInputFiles(files, { timeout: 180000 });
    const shown = await waitForPhotos(page, files.length);
    if (shown === null) throw new Error(`Las ${files.length} fotos no terminaron de cargar en la galería (tiempo agotado)`);
    console.log(`Fotos visibles en la galería: ${shown}`);

    if (!SAVE) {
      console.log('SIMULACIÓN: las fotos están subidas en la pantalla pero no se guardó nada. Usa --guardar para guardarlas.');
      return;
    }

    const answer = await nextAnswer(`Esto guarda ${files.length} fotos en la propiedad ${alterId} de AlterEstate. Escribe SI para guardar: `);
    if (answer.trim() !== 'SI') {
      console.log('Cancelado. No se guardó nada.');
      return;
    }
    await page.getByRole('button', { name: /^Guardar/ }).locator('visible=true').last().click({ timeout: 15000 });
    await page.waitForTimeout(5000);
    console.log('Fotos guardadas en AlterEstate:', page.url());
  } finally {
    // The downloaded copies are temporary; their folder is removed with them.
    if (files.length) await fs.rm(path.dirname(files[0]), { recursive: true, force: true });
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
