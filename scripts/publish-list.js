#!/usr/bin/env node
// Publica una lista de links de Plusval desde el servidor, sin pestaña web abierta.
// Uso: npm run publicar-lista -- <archivo.txt> [--user 1] [--port <puerto del usuario>] [--dry-run]
// Usa los mismos módulos que la app: duplicados, registro y Chrome.
// Cada link publicado se quita del archivo. Se detiene si Mercado Libre pide sesión,
// si no se puede registrar una publicación o si fallan 5 seguidas.
const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config({ quiet: true, path: path.join(__dirname, '..', '.env') });
const { publishProperty } = require('../src/browser/publisher');
const { scrapeProperty, extractPropertyId } = require('../src/backend/services/scraper');
const registry = require('../src/backend/registry');
const auth = require('../src/backend/auth');
const db = require('../src/backend/db');
const { recordError, resolveErrors } = require('../src/backend/publish-errors');
const { findLearnedLocation, countUse } = require('../src/backend/location-memory');
const { findLearnedFixes, countFixUses } = require('../src/backend/fix-memory');
// Errors from this script land in the same table as the app's batches, under this label.
const BATCH_LABEL = 'publicar-lista';

const args = process.argv.slice(2);
const flag = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const listFile = args[0] && !args[0].startsWith('--') ? args[0] : null;
const USER_ID = Number(flag('--user') || 1);
const PORT = Number(flag('--port') || require('../src/browser/chrome').portFor(USER_ID));
const DRY_RUN = args.includes('--dry-run');
const MAX_FAILS_IN_A_ROW = 5;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const readList = () => fs.readFileSync(listFile, 'utf8').split('\n').map(s => s.trim()).filter(Boolean);
const dropFromList = id => fs.writeFileSync(listFile, readList().filter(l => extractPropertyId(l) !== id).join('\n') + '\n');

// A listing that cannot succeed (e.g. no photos) goes to a side file so it never blocks the run.
const skippedFile = () => listFile.replace(/\.txt$/, '') + '-omitidas.txt';
function skip(id, reason) {
  fs.appendFileSync(skippedFile(), `${id}\t${reason}\n`);
  dropFromList(id);
  console.log(id, 'omitida:', reason);
}

async function withRetry(fn, tries = 3) {
  for (let i = 1; ; i++) {
    try { return await fn(); }
    catch (err) { if (i >= tries) throw err; await sleep(4000 * i); }
  }
}

async function main() {
  if (!listFile) throw new Error('Indica el archivo de la lista: npm run publicar-lista -- lista.txt');
  const profile = await auth.getUserProfile(USER_ID);
  let fails = 0;

  for (const link of readList()) {
    const id = extractPropertyId(link);
    // registry throws on database errors, so an unknown state never looks like "not published".
    if (await registry.isPublishedByUser(id, USER_ID)) {
      dropFromList(id);
      console.log(id, 'ya estaba publicada, quitada de la lista');
      continue;
    }
    if (DRY_RUN) { console.log(id, 'pendiente (dry-run, no publica)'); continue; }

    try {
      const property = await withRetry(() => scrapeProperty(`https://plusval.com.do/propiedad/${id}`));
      // Same memories as the app: what the user fixed before for this sector and property type.
      const learnedLocation = await findLearnedLocation(property.location).catch(() => null);
      const learnedFixes = await findLearnedFixes(property.propertyType).catch(() => []);
      const result = await publishProperty(property, () => {}, profile, PORT, { learnedLocation, learnedFixes });
      if (result.captcha) {
        console.log(id, 'CAPTCHA: Mercado Libre pidió verificación. Detenido; resuélvelo en Chrome y relanza.');
        break;
      }
      if (!result.published && /ninguna foto/i.test(result.message || '')) {
        skip(id, 'sin fotos descargables en Plusval');
      } else if (!result.published) {
        fails++;
        console.log(id, 'no publicada:', result.message);
        // With where it stopped, so the app can continue that tab and learn the fix.
        await recordError(USER_ID, BATCH_LABEL, id, result.resume?.stage ?? null, result.message || 'No publicada',
          { ...result.resume, choice: result.choice, title: property.title }).catch(e => console.log('No se pudo registrar el error:', e.message));
        if (/sesión/i.test(result.message || '')) { console.log('Sesión de Mercado Libre expiró. Detenido.'); break; }
      } else {
        try {
          await registry.markPublished(USER_ID, property.id, property.title, property.sourceUrl, result.url);
        } catch (recErr) {
          // Listed on Mercado Libre but not recorded: stop, never retry it silently.
          console.log(id, 'PUBLICADA en ML pero NO registrada. Detenido:', recErr.message, result.url);
          break;
        }
        if (result.usedLearned) await countUse(property.location).catch(() => {});
        if (result.usedFixes?.length) await countFixUses(property.propertyType, result.usedFixes).catch(() => {});
        await resolveErrors(USER_ID, id, { resolution: 'publicada en lote', mlUrl: result.url }).catch(() => {});
        dropFromList(id);
        fails = 0;
        console.log(id, 'publicada', result.url);
      }
    } catch (err) {
      fails++;
      console.log(id, 'error:', err.message.split('\n')[0]);
      await recordError(USER_ID, BATCH_LABEL, id, err.resume?.stage ?? null, err.message.split('\n')[0], { ...err.resume }).catch(() => {});
      if (/Primero abre Chrome|sesión/i.test(err.message)) { console.log('Chrome o sesión no disponible. Detenido.'); break; }
    }
    if (fails >= MAX_FAILS_IN_A_ROW) { console.log(`${MAX_FAILS_IN_A_ROW} fallas seguidas. Detenido.`); break; }
    await sleep(1000);
  }
  console.log('FIN. Quedan en la lista:', readList().length);
}

main()
  .catch(err => { console.error('ERROR', err.message); process.exitCode = 1; })
  .finally(() => db.end());
