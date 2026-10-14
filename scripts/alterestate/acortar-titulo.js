#!/usr/bin/env node
// Acorta a 80 caracteres el título del anuncio de fichas ya creadas en AlterEstate, desde la Chrome de la app.
// Uso: node scripts/alterestate/acortar-titulo.js <id AlterEstate> [<id> ...] [--port 9402] [--guardar]
// Sin --guardar solo muestra el título actual y el nuevo. Con --guardar pide escribir SI una vez y guarda cada ficha.
const { connect, portFor } = require('../../src/browser/chrome');
const { shortenTitle, MAX_TITLE } = require('./titulo');
const { startAnswers, nextAnswer, stopAnswers } = require('./respuestas');

const args = process.argv.slice(2);
const flag = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const ids = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
const PORT = Number(flag('--port') || portFor(1));
const SAVE = args.includes('--guardar');

const editUrl = id => `https://app.alterestate.com/properties/edit/${id}`;

// The label's for= points at the field; the title is the only field with this label.
async function titleField(page) {
  const label = page.locator('label').filter({ hasText: 'Título del anuncio' }).first();
  const id = await label.getAttribute('for', { timeout: 20000 });
  const field = page.locator('#' + id + ':visible').first();
  await field.waitFor({ state: 'visible', timeout: 20000 });
  return field;
}

async function readTitle(page, id) {
  await page.goto(editUrl(id), { waitUntil: 'domcontentloaded', timeout: 45000 });
  const field = await titleField(page);
  // The form fills its fields after it renders; an empty title is waited out, never treated as the real value.
  for (let k = 0; k < 30 && !(await field.inputValue()); k++) await page.waitForTimeout(500);
  if (!(await field.inputValue())) throw new Error(`La ficha ${id} no cargó su título; no se toca`);
  return { field };
}

async function main() {
  if (!ids.length) throw new Error('Uso: node scripts/alterestate/acortar-titulo.js <id AlterEstate> [<id> ...] [--guardar]');
  if (SAVE) startAnswers();
  const { browser, context } = await connect(PORT);
  const page = await context.newPage();
  try {
    const plan = [];
    for (const id of ids) {
      const { field } = await readTitle(page, id);
      const current = await field.inputValue();
      const next = shortenTitle(current);
      plan.push({ id, current, next });
      console.log(`${id}: ${current.length} -> ${next.length} | ${next === current ? '(sin cambio)' : next}`);
    }
    const changes = plan.filter(p => p.next !== p.current);
    if (!changes.length) return console.log('Ningún título pasa de ' + MAX_TITLE + ' caracteres.');
    if (!SAVE) return console.log(`SIMULACIÓN: no se guardó nada. Usa --guardar para cambiar ${changes.length} títulos.`);

    const answer = await nextAnswer(`Esto cambia el título de ${changes.length} fichas REALES en AlterEstate. Escribe SI para guardar: `);
    if (answer.trim() !== 'SI') return console.log('Cancelado. No se guardó nada.');

    for (const { id, next } of changes) {
      const { field } = await readTitle(page, id);
      await field.fill(next);
      await page.getByRole('button', { name: 'Guardar', exact: true }).locator('visible=true').last().click({ timeout: 15000 });
      await page.waitForTimeout(6000);
      // Checked by reopening the edit page: the saved title must be the new one.
      const saved = await (await readTitle(page, id)).field.inputValue();
      console.log(`${id}: ${saved === next ? 'título guardado' : 'NO se guardó: quedó "' + saved + '"'}`);
    }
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
