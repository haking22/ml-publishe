#!/usr/bin/env node
// Pone "ID: <id de Plusval>" al final de la descripción de los anuncios de Mercado Libre que no lo tienen.
// Uso: npm run poner-id -- [--user 3] [--port <puerto>] [--apply] [--limit N] [--codes 760535536,...]
//
// Sin --apply solo lee: busca los anuncios activos que no están en el inventario y no traen ID, los
// compara con las propiedades del CRM de Plusval y escribe reports/poner-id-<fecha>.md/.csv.
// Un ID solo se propone si el título y el precio coinciden con una única propiedad; si no, queda como
// "ambiguo" o "sin coincidencia" para revisar a mano. Con --apply escribe el ID uno por uno, salta el
// anuncio que falle y se detiene tras tres fallos seguidos. Prueba primero con --apply --limit 1.
const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config({ quiet: true, path: path.join(__dirname, '..', '.env') });
const { openListingSession, readActiveListings, readListingDescription, mlCodeFromUrl } = require('../src/browser/listings');
const { scrapeProperty } = require('../src/backend/services/scraper');
const { plusvalIdFrom } = require('../src/backend/services/ml-sync');
const { listCrmPropertyIds } = require('../src/browser/crm');
const registry = require('../src/backend/registry');
const db = require('../src/backend/db');
const chrome = require('../src/browser/chrome');

const args = process.argv.slice(2);
const flag = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const USER_ID = Number(flag('--user') || 3);
const PORT = Number(flag('--port') || chrome.portFor(USER_ID));
const APPLY = args.includes('--apply');
const LIMIT = Number(flag('--limit') || 0);
const ONLY = new Set((flag('--codes') || '').split(',').map(s => s.trim()).filter(Boolean));
const CRM_URL = 'https://crmv3.plusval.com.do/propiedades';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const csv = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const num = s => { const n = Number(String(s || '').replace(/,/g, '')); return Number.isFinite(n) && n > 0 ? n : null; };

// What the public listing page shows: price with currency, rooms, bathrooms and total area.
function readFacts(text) {
  const price = text.match(/(US\$|RD\$|\$)\s*\n?\s*([\d][\d,.]*)/);
  return {
    currency: price ? (price[1] === 'US$' ? 'USD' : 'DOP') : null,
    price: price ? num(price[2]) : null,
    bedrooms: num((text.match(/(\d+)\s*hab\./) || [])[1]),
    bathrooms: num((text.match(/(\d+(?:\.\d+)?)\s*baños?/) || [])[1]),
    area: num((text.match(/([\d.,]+)\s*m²\s*totales/) || [])[1])
  };
}

// An ID is proposed only when title and price single out one Plusval property.
function match(listing, facts, pool) {
  const byTitle = pool.filter(p => norm(p.title) === norm(listing.title));
  const samePrice = byTitle.filter(p => facts.price && Math.round(p.price) === Math.round(facts.price) && (!facts.currency || p.currency === facts.currency));
  if (samePrice.length === 1) return { status: 'seguro', id: samePrice[0].id };
  if (samePrice.length > 1) {
    const narrowed = samePrice.filter(p => (!facts.bedrooms || p.bedrooms === facts.bedrooms) && (!facts.bathrooms || p.bathrooms === facts.bathrooms));
    return narrowed.length === 1 ? { status: 'seguro', id: narrowed[0].id } : { status: 'ambiguo', ids: samePrice.map(p => p.id) };
  }
  if (byTitle.length) return { status: 'ambiguo', ids: byTitle.map(p => p.id), note: 'El título coincide pero el precio no' };
  return { status: 'sin coincidencia' };
}

async function appendIdOnMl(page, code, id) {
  const url = `https://www.mercadolibre.com.do/publicaciones/inmuebles/MRD${code}/modificar`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  const task = page.locator('#title_and_description_task');
  await task.waitFor({ timeout: 30000 });
  if (/captcha|verification/i.test(page.url())) throw new Error('Mercado Libre pidió verificación. Resuélvela en Chrome y vuelve a correr el script.');
  await task.getByText('Título y descripción').first().click();
  const box = task.locator('textarea').first();
  await box.waitFor({ timeout: 15000 });
  const current = await box.inputValue();
  if (plusvalIdFrom(current)) return 'ya-tenia';
  await box.fill(`${current.trimEnd()}\n\nID: ${id}`);
  await task.getByRole('button', { name: 'Confirmar' }).first().click();
  await page.waitForTimeout(3000);
  // Check against what Mercado Libre stores after a reload, not against what was typed.
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await task.waitFor({ timeout: 30000 });
  await task.getByText('Título y descripción').first().click();
  const saved = task.locator('textarea').first();
  await saved.waitFor({ timeout: 15000 });
  return plusvalIdFrom(await saved.inputValue()) === String(id) ? 'ok' : 'no-verificado';
}

async function main() {
  console.log(`Usuario ${USER_ID}, Chrome en el puerto ${PORT}, modo ${APPLY ? 'APLICAR' : 'solo reporte'}`);
  const inventory = await registry.getUserInventory(USER_ID);
  const knownCodes = new Set(inventory.map(r => mlCodeFromUrl(r.ml_url) || mlCodeFromUrl(r.ml_item_id)).filter(Boolean));
  const knownIds = new Set(inventory.map(r => String(r.property_id)));

  const session = await openListingSession(PORT);
  const rows = [];
  try {
    const { listings } = await readActiveListings(session, { onPage: e => process.stdout.write(`\rLeyendo panel: página ${e.page}, ${e.found} anuncios`) });
    let unknown = listings.filter(l => !knownCodes.has(l.code));
    if (ONLY.size) unknown = unknown.filter(l => ONLY.has(l.code));
    console.log(`\n${listings.length} anuncios activos, ${unknown.length} fuera del inventario`);

    for (const [i, l] of unknown.entries()) {
      const text = await readListingDescription(session, l, {});
      process.stdout.write(`\rDescripciones ${i + 1}/${unknown.length}`);
      if (plusvalIdFrom(text)) continue;
      rows.push({ code: l.code, title: l.title, url: l.url, facts: readFacts(text), status: null, id: '', note: '' });
      await sleep(400);
    }
    console.log(`\n${rows.length} sin ID de Plusval`);
    if (!rows.length) return;

    // The CRM list is the pool of the user's own properties; each one is read from its public Plusval page.
    const ids = await listCrmPropertyIds(USER_ID, CRM_URL, 5000);
    console.log(`${ids.length} propiedades en el CRM`);
    const pool = [];
    for (const [i, id] of ids.entries()) {
      try {
        const p = await scrapeProperty(`https://plusval.com.do/propiedad/${id}`);
        pool.push({ id, title: p.title, price: p.price, currency: p.currency, bedrooms: p.bedrooms, bathrooms: p.bathrooms });
      } catch { /* a property Plusval no longer serves cannot be matched */ }
      process.stdout.write(`\rPlusval ${i + 1}/${ids.length}`);
      await sleep(250);
    }
    console.log();

    for (const r of rows) {
      const m = match(r, r.facts, pool);
      r.status = m.status; r.id = m.id || (m.ids || []).join(' / '); r.note = m.note || '';
      if (m.status === 'seguro' && knownIds.has(String(m.id))) { r.status = 'duplicado'; r.note = 'Esa propiedad ya está en el inventario con otro anuncio'; }
    }
    const counts = rows.reduce((a, r) => (a[r.status] = (a[r.status] || 0) + 1, a), {});

    const date = new Date().toISOString().slice(0, 10);
    fs.mkdirSync(path.join(__dirname, '..', 'reports'), { recursive: true });
    const base = path.join(__dirname, '..', 'reports', `poner-id-${date}`);
    fs.writeFileSync(`${base}.csv`, ['codigo,titulo,precio,estado,id_plusval,nota',
      ...rows.map(r => [r.code, r.title, `${r.facts.currency || ''} ${r.facts.price || ''}`.trim(), r.status, r.id, r.note].map(csv).join(','))].join('\n') + '\n');
    fs.writeFileSync(`${base}.md`, [`# Anuncios sin ID de Plusval (${date})`, '',
      Object.entries(counts).map(([k, v]) => `${k}: ${v}`).join(' · '), '',
      '| Código | Título | Precio | Estado | ID Plusval | Nota |', '|---|---|---|---|---|---|',
      ...rows.map(r => `| ${r.code} | ${r.title} | ${r.facts.currency || ''} ${r.facts.price || ''} | ${r.status} | ${r.id} | ${r.note} |`)].join('\n') + '\n');
    console.log(`Reporte: ${base}.md y .csv`, counts);

    if (!APPLY) { console.log('Solo reporte. Para escribir los IDs "seguro": --apply (empieza con --limit 1).'); return; }

    // One listing that will not open or verify is skipped and listed at the end; three failures in a row stop the run.
    let done = 0, failsInARow = 0;
    const failed = [];
    for (const r of rows.filter(x => x.status === 'seguro')) {
      if (LIMIT && done >= LIMIT) break;
      process.stdout.write(`MRD-${r.code}: "${r.title}" -> ID: ${r.id} ... `);
      let result = null, reason = 'no se pudo comprobar el cambio';
      for (let attempt = 1; attempt <= 2 && result !== 'ok' && result !== 'ya-tenia'; attempt++) {
        try { result = await appendIdOnMl(session.page, r.code, r.id); } catch (err) { reason = err.message.split('\n')[0]; }
      }
      if (result === 'ok' || result === 'ya-tenia') { console.log(result === 'ok' ? 'ok' : 'ya tenía ID'); done++; failsInARow = 0; await sleep(2500); continue; }
      console.log(`FALLÓ (${reason})`);
      failed.push(r.code);
      if (++failsInARow >= 3) { console.log('Tres fallos seguidos: me detengo.'); process.exitCode = 1; break; }
    }
    console.log(`${done} IDs escritos, ${failed.length} fallaron${failed.length ? ': ' + failed.join(', ') : ''}`);
  } finally {
    await session.close();
  }
}

main().catch(err => { console.error(`\nError: ${err.message}`); process.exitCode = 1; }).finally(() => db.end?.().catch?.(() => {}));
