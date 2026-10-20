#!/usr/bin/env node
// Reescribe los títulos repetidos de los anuncios activos en Mercado Libre.
// Uso: npm run retitulo -- [--user 3] [--port <puerto>] [--all] [--apply] [--limit N] [--codes 760535536,760535538]
// Sin --apply solo lee y escribe el reporte reports/retitulo-<fecha>.md/.csv. Con --apply cambia los títulos
// uno por uno, salta el anuncio que falle y se detiene tras tres fallos seguidos. Prueba con --limit 1.
const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config({ quiet: true, path: path.join(__dirname, '..', '.env') });
const { openListingSession, readActiveListings, mlCodeFromUrl } = require('../src/browser/listings');
const { scrapeProperty } = require('../src/backend/services/scraper');
const { buildTitle } = require('../src/backend/services/title');
const registry = require('../src/backend/registry');
const db = require('../src/backend/db');
const chrome = require('../src/browser/chrome');

const args = process.argv.slice(2);
const flag = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const USER_ID = Number(flag('--user') || 3);
const PORT = Number(flag('--port') || chrome.portFor(USER_ID));
const APPLY = args.includes('--apply');
const ALL = args.includes('--all');
const LIMIT = Number(flag('--limit') || 0);
const ONLY = new Set((flag('--codes') || '').split(',').map(s => s.trim()).filter(Boolean));

const sleep = ms => new Promise(r => setTimeout(r, ms));
const norm = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const csv = v => `"${String(v ?? '').replace(/"/g, '""')}"`;

async function setTitleOnMl(page, code, title) {
  await page.goto(`https://www.mercadolibre.com.do/publicaciones/inmuebles/MRD${code}/modificar`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  const task = page.locator('#title_and_description_task');
  await task.waitFor({ timeout: 30000 });
  if (/captcha|verification/i.test(page.url())) throw new Error('Mercado Libre pidió verificación. Resuélvela en Chrome y vuelve a correr el script.');
  await task.getByText('Título y descripción').first().click();
  const input = page.locator('input#title').first();
  await input.waitFor({ timeout: 15000 });
  await input.fill(title);
  await task.getByRole('button', { name: 'Confirmar' }).first().click();
  await page.waitForTimeout(3000);
  // Check against what Mercado Libre now shows, not against what was typed.
  await page.goto(`https://www.mercadolibre.com.do/publicaciones/inmuebles/MRD${code}/modificar`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(5000);
  // The collapsed "Título y descripción" card hides the title; the page header shows the saved one (title-cased).
  const shown = await page.evaluate(() => document.body.innerText);
  return norm(shown).includes(norm(title));
}

async function main() {
  console.log(`Usuario ${USER_ID}, Chrome en el puerto ${PORT}, modo ${APPLY ? 'APLICAR' : 'solo reporte'}`);
  const inventory = await registry.getUserInventory(USER_ID);
  const byCode = new Map(inventory.map(r => [mlCodeFromUrl(r.ml_url), r]).filter(([c]) => c));

  const session = await openListingSession(PORT);
  const rows = [];
  try {
    const { listings } = await readActiveListings(session, { onPage: e => process.stdout.write(`\rLeyendo panel: página ${e.page}, ${e.found} anuncios`) });
    console.log(`\n${listings.length} anuncios activos en Mercado Libre`);

    const groups = new Map();
    for (const l of listings) groups.set(norm(l.title), (groups.get(norm(l.title)) || 0) + 1);
    let targets = listings.filter(l => ALL || groups.get(norm(l.title)) > 1);
    if (ONLY.size) targets = targets.filter(l => ONLY.has(l.code));
    console.log(`${targets.length} anuncios a revisar${ALL ? '' : ' (con título repetido)'}`);

    for (const [i, l] of targets.entries()) {
      const row = { code: l.code, current: l.title, group: groups.get(norm(l.title)), propertyId: null, next: null, note: '' };
      rows.push(row);
      const item = byCode.get(l.code);
      if (!item) { row.note = 'No está en el inventario: no sé de qué propiedad de Plusval viene'; continue; }
      row.propertyId = item.property_id;
      try {
        row.next = buildTitle(await scrapeProperty(item.source_url || `https://plusval.com.do/propiedad/${item.property_id}`));
      } catch (err) { row.note = `Plusval: ${err.message}`; }
      process.stdout.write(`\rPlusval ${i + 1}/${targets.length}`);
      await sleep(300);
    }
    console.log();

    // A new title that still repeats (another new title or a title already on Mercado Libre) is not applied.
    const taken = new Map();
    for (const l of listings) taken.set(norm(l.title), (taken.get(norm(l.title)) || 0) + 1);
    const fresh = new Map();
    for (const r of rows) if (r.next) fresh.set(norm(r.next), (fresh.get(norm(r.next)) || 0) + 1);
    for (const r of rows) {
      if (!r.next) continue;
      if (norm(r.next) === norm(r.current)) r.note = 'Ya es igual';
      else if (fresh.get(norm(r.next)) > 1) r.note = 'El título nuevo sigue repetido con otro anuncio: hay que diferenciarlo a mano';
      else if (taken.has(norm(r.next))) r.note = 'Ya existe un anuncio con ese título';
    }

    const date = new Date().toISOString().slice(0, 10);
    fs.mkdirSync(path.join(__dirname, '..', 'reports'), { recursive: true });
    const base = path.join(__dirname, '..', 'reports', `retitulo-${date}`);
    fs.writeFileSync(`${base}.csv`, ['codigo,propiedad,repetido_x,titulo_actual,titulo_nuevo,nota',
      ...rows.map(r => [r.code, r.propertyId, r.group, r.current, r.next, r.note].map(csv).join(','))].join('\n') + '\n');
    const ready = rows.filter(r => r.next && !r.note);
    fs.writeFileSync(`${base}.md`, [`# Títulos repetidos (${date})`, '',
      `${rows.length} revisados · ${ready.length} listos para cambiar · ${rows.length - ready.length} con nota`, '',
      '| Código | Actual | Nuevo | Nota |', '|---|---|---|---|',
      ...rows.map(r => `| ${r.code} | ${r.current} | ${r.next || ''} | ${r.note} |`)].join('\n') + '\n');
    console.log(`Reporte: ${base}.md y .csv — ${ready.length} listos, ${rows.length - ready.length} con nota`);

    if (!APPLY) { console.log('Solo reporte. Para cambiar los títulos: --apply (empieza con --limit 1).'); return; }

    // One listing that will not open or verify is skipped and listed at the end; three failures in a row stop the run.
    let done = 0, failsInARow = 0;
    const failed = [];
    for (const r of ready) {
      if (LIMIT && done >= LIMIT) break;
      process.stdout.write(`MRD-${r.code}: "${r.current}" -> "${r.next}" ... `);
      let ok = false, reason = 'no se pudo comprobar el cambio';
      for (let attempt = 1; attempt <= 2 && !ok; attempt++) {
        try { ok = await setTitleOnMl(session.page, r.code, r.next); } catch (err) { reason = err.message.split('\n')[0]; }
      }
      if (ok) { console.log('ok'); done++; failsInARow = 0; await sleep(2500); continue; }
      console.log(`FALLÓ (${reason})`);
      failed.push({ code: r.code, reason });
      if (++failsInARow >= 3) { console.log('Tres fallos seguidos: me detengo.'); process.exitCode = 1; break; }
    }
    console.log(`${done} títulos cambiados, ${failed.length} fallaron${failed.length ? ': ' + failed.map(f => f.code).join(', ') : ''}`);
  } finally {
    await session.close();
  }
}

main().catch(err => { console.error(`\nError: ${err.message}`); process.exitCode = 1; }).finally(() => db.end?.().catch?.(() => {}));
