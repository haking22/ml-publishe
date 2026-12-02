#!/usr/bin/env node
// Publica una lista de links de Plusval desde el servidor, sin pestaña web abierta.
// Uso: npm run publicar-lista -- <archivo.txt> [--user 1] [--port <puerto del usuario>] [--dry-run]
// Usa los mismos módulos que la app: duplicados, registro y Chrome.
// Cada link publicado se quita del archivo. Se detiene si Mercado Libre pide sesión,
// si no se puede registrar una publicación o si fallan 5 seguidas.
const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config({ quiet: true, path: path.join(__dirname, '..', '.env') });
const { publishProperty, prewarmListing, downloadPhotos } = require('../src/browser/publisher');
const { scrapeProperty, extractPropertyId } = require('../src/backend/services/scraper');
const registry = require('../src/backend/registry');
const auth = require('../src/backend/auth');
const db = require('../src/backend/db');
const { notify } = require('../src/backend/notify');
const { askByEmail, repliesEnabled } = require('../src/backend/email-decision');
const { recordError, resolveErrors } = require('../src/backend/publish-errors');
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

// Reads the next listing from Plusval, and downloads its photos, while the current one is being published,
// so each publication starts without waiting on either (the app's batches do the same).
const scraped = new Map();
const fetchProperty = id => withRetry(() => scrapeProperty(`https://plusval.com.do/propiedad/${id}`));
function prefetch(id) {
  if (!id || scraped.has(id)) return;
  const p = fetchProperty(id).then(property => ({
    ...property,
    prefetchedPhotos: property.images?.length ? downloadPhotos(property.images).catch(() => []) : null
  }));
  p.catch(() => {}); // a failed read is retried when its turn comes
  scraped.set(id, p);
}
function takeProperty(id) {
  const p = scraped.get(id);
  scraped.delete(id);
  return p ? p.catch(() => fetchProperty(id)) : fetchProperty(id);
}

async function main() {
  if (!listFile) throw new Error('Indica el archivo de la lista: npm run publicar-lista -- lista.txt');
  const profile = await auth.getUserProfile(USER_ID);
  let fails = 0;
  let halted = null;
  const halt = reason => { halted = reason; console.log(reason); };

  const links = readList();
  // With replies on, a failed listing is emailed with its options and the run waits for the answer.
  let resume = null;
  const decide = async (id, message, failed) => {
    if (!repliesEnabled()) return null;
    console.log(id, 'esperando tu respuesta por correo (hasta 30 min)');
    const reply = await askByEmail({ propertyId: id, userId: USER_ID, stage: failed.resume?.stage, message, choice: failed.choice });
    console.log(id, reply ? `respuesta: ${reply.action}${reply.answer ? ` (${reply.answer})` : ''}` : 'sin respuesta, sigo con el siguiente');
    if (reply?.action === 'retry') resume = failed.resume ? { ...failed.resume, ...(reply.answer ? { chosenAddress: reply.answer } : {}) } : null;
    return reply;
  };
  for (let i = 0; i < links.length; i++) {
    const id = extractPropertyId(links[i]);
    // registry throws on database errors, so an unknown state never looks like "not published".
    if (await registry.isPublishedByUser(id, USER_ID)) {
      dropFromList(id);
      console.log(id, 'ya estaba publicada, quitada de la lista');
      continue;
    }
    if (DRY_RUN) { console.log(id, 'pendiente (dry-run, no publica)'); continue; }

    const resumeNow = resume;
    resume = null;
    try {
      const property = await takeProperty(id);
      prefetch(links[i + 1] && extractPropertyId(links[i + 1]));
      // Open the next form in Mercado Libre once this one reaches Ubicación, as the app's batches do.
      let warming = false;
      const onProgress = progress => {
        if (!warming && links[i + 1] && progress.stage === 'Ubicación') { warming = true; prewarmListing(PORT); }
      };
      // Same lock as the app: a sync or batch running in a server waits for this publication, and the other way round.
      const result = await registry.exclusive(() => publishProperty(property, onProgress, profile, PORT, { resume: resumeNow }));
      if (result.captcha) {
        halt(`${id} CAPTCHA: Mercado Libre pidió verificación. Detenido; resuélvelo en Chrome y relanza.`);
        break;
      }
      if (!result.published && /ninguna foto/i.test(result.message || '')) {
        skip(id, 'sin fotos descargables en Plusval');
      } else if (!result.published) {
        fails++;
        console.log(id, 'no publicada:', result.message);
        await recordError(USER_ID, BATCH_LABEL, id, result.resume?.stage ?? null, result.message || 'No publicada').catch(e => console.log('No se pudo registrar el error:', e.message));
        if (/sesión/i.test(result.message || '')) { halt('Sesión de Mercado Libre expiró. Detenido.'); break; }
        const reply = await decide(id, result.message || 'No publicada', result);
        if (reply?.action === 'stop') { halt('Detenido por tu respuesta.'); break; }
        if (reply?.action === 'retry') { fails--; i--; continue; }
      } else {
        try {
          await registry.markPublished(USER_ID, property.id, property.title, property.sourceUrl, result.url);
        } catch (recErr) {
          // Listed on Mercado Libre but not recorded: stop, never retry it silently.
          halt(`${id} PUBLICADA en ML pero NO registrada. Detenido: ${recErr.message} ${result.url}`);
          break;
        }
        await resolveErrors(USER_ID, id).catch(() => {});
        dropFromList(id);
        fails = 0;
        console.log(id, 'publicada', result.url);
      }
    } catch (err) {
      fails++;
      console.log(id, 'error:', err.message.split('\n')[0]);
      await recordError(USER_ID, BATCH_LABEL, id, err.resume?.stage ?? null, err.message.split('\n')[0]).catch(() => {});
      if (/Primero abre Chrome|sesión/i.test(err.message)) { halt('Chrome o sesión no disponible. Detenido.'); break; }
      const reply = await decide(id, err.message.split('\n')[0], err);
      if (reply?.action === 'stop') { halt('Detenido por tu respuesta.'); break; }
      if (reply?.action === 'retry') { fails--; i--; continue; }
    }
    if (fails >= MAX_FAILS_IN_A_ROW) { halt(`${MAX_FAILS_IN_A_ROW} fallas seguidas. Detenido.`); break; }
    await sleep(1000);
  }
  const left = readList().length;
  console.log('FIN. Quedan en la lista:', left);
  // Told only when a person is needed: the run stopped, or some listings are still waiting.
  if (!DRY_RUN && (halted || left)) await notify(`publicar-lista (usuario ${USER_ID})`, `${halted || 'Terminó con errores.'} Quedan ${left} en la lista.`);
}

main()
  .catch(async err => {
    console.error('ERROR', err.message);
    process.exitCode = 1;
    await notify(`publicar-lista falló (usuario ${USER_ID})`, err.message.split('\n')[0]);
  })
  .finally(() => db.end());
