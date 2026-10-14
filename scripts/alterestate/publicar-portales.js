#!/usr/bin/env node
// Publica fichas de AlterEstate en Mercado Libre, Corotos y Listglobally desde la pestaña Portales, en la Chrome de la app.
// Uso: node scripts/alterestate/publicar-portales.js <id AlterEstate> [<id> ...] [--port 9402]
// Cada portal ya publicado se salta. AlterEstate pide confirmar con un cuadro del navegador; se acepta solo si habla de ese portal.
const { connect, portFor } = require('../../src/browser/chrome');

const args = process.argv.slice(2);
const flag = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const ids = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
const PORT = Number(flag('--port') || portFor(1));
const PORTALS = ['Mercado Libre', 'Corotos', 'Listglobally'];

// The row of a portal holds its name and its single action button ("Publicar" or "Enviar") until it is published.
function actionButton(page, portal) {
  // The closest block with a Publicar/Enviar button: a row can also hold other buttons ("Ver errores") that must not stop the climb.
  const action = 'button[normalize-space(.)="Publicar" or normalize-space(.)="Enviar"]';
  return page.locator(`xpath=//*[normalize-space(text())="${portal}"]/ancestor::*[.//${action}][1]//${action}`).locator('visible=true').first();
}

// A portal counts as published when its row offers "Ver Anuncio".
async function isPublished(page, portal) {
  return page.evaluate(name => {
    const label = [...document.querySelectorAll('*')].find(e => e.childElementCount === 0 && e.textContent.trim() === name);
    let box = label;
    while (box && !box.querySelector('button')) box = box.parentElement;
    return !!box && /Ver Anuncio/.test(box.innerText);
  }, portal);
}

async function publishOne(page, id) {
  await page.goto(`https://app.alterestate.com/properties/view/${id}`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(4000);
  await page.getByText('Portales', { exact: true }).locator('visible=true').first().click({ timeout: 15000 });
  await page.waitForTimeout(2500);
  const result = {};
  for (const portal of PORTALS) {
    if (await isPublished(page, portal)) { result[portal] = 'ya estaba publicada'; continue; }
    const button = actionButton(page, portal);
    if (!(await button.isVisible().catch(() => false))) { result[portal] = 'sin botón'; continue; }
    await button.click({ timeout: 15000 });
    // The confirmation closes by itself once accepted; the row then changes to "Ver Anuncio".
    let done = false;
    for (let k = 0; k < 30 && !done; k++) {
      await page.waitForTimeout(1000);
      done = await isPublished(page, portal);
    }
    result[portal] = done ? 'publicada' : 'sin confirmar';
  }
  return result;
}

async function main() {
  if (!ids.length) throw new Error('Uso: node scripts/alterestate/publicar-portales.js <id AlterEstate> [<id> ...]');
  const { browser, context } = await connect(PORT);
  try {
    for (const id of ids) {
      const page = await context.newPage();
      // A confirm() is accepted only if it asks to publish/send to the portal being handled; anything else is dismissed.
      page.on('dialog', async d => {
        const message = d.message();
        const aboutPortal = PORTALS.some(p => message.toLowerCase().includes(p.toLowerCase()));
        if (aboutPortal && /publicar|enviar/i.test(message) && !/elimin|borrar|quitar|dejar de/i.test(message)) await d.accept();
        else { console.log(`  (cuadro rechazado: ${message})`); await d.dismiss(); }
      });
      try {
        console.log(id, JSON.stringify(await publishOne(page, id)));
      } catch (err) {
        console.log(id, 'Error:', err.message.split('\n')[0]);
      } finally {
        await page.close().catch(() => {});
      }
    }
  } finally {
    // Disconnects Playwright only; the user's Chrome window stays open.
    await browser.close();
  }
}

main().catch(err => {
  console.error('Error:', err.message.split('\n')[0]);
  process.exit(1);
});
