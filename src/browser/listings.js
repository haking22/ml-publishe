const { connect } = require('./chrome');

const LIST_URL = 'https://vendedores.mercadolibre.com.do/publicaciones/listado';

// Mercado Libre listing codes look like MRD-760757266; the seller panel searches by the number only.
function mlCodeFromUrl(url) {
  const match = String(url || '').match(/MRD-?(\d{6,})/i);
  return match ? match[1] : null;
}

async function openAndSelect(page, code) {
  await page.goto(LIST_URL, { waitUntil: 'domcontentloaded', timeout: 45000 });
  const search = page.getByPlaceholder('Buscar por título, código o SKU');
  await search.waitFor({ timeout: 30000 });
  // Let the full list finish loading first; otherwise it can overwrite the search result.
  await page.waitForFunction(() => /\b\d[\d.,]*\s+publicaciones?\b/.test(document.body.innerText), null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1500);
  await search.click();
  await search.fill(code);
  await search.press('Enter');
  // Wait for the row (or an empty result) instead of a fixed pause; the list can be slow to load.
  await page.waitForFunction(code => document.body.innerText.includes(`#${code}`) || /\b0 publicaciones\b/.test(document.body.innerText), code, { timeout: 25000 }).catch(() => {});
  await page.waitForTimeout(1000);
  if (/captcha/i.test(page.url())) return { error: 'Mercado Libre pidió un captcha. Resuélvelo en Chrome y vuelve a intentar.' };

  // The row is the closest ancestor of the listing link that holds exactly one checkbox.
  const found = await page.evaluate(code => {
    const link = [...document.querySelectorAll('a[href]')].find(a => new RegExp(`MRD-${code}`).test(a.href) && !a.id.includes('nav'));
    if (!link) return null;
    let row = link;
    for (let i = 0; i < 14 && row.parentElement; i++) {
      row = row.parentElement;
      if (row.querySelectorAll('input[type=checkbox]').length === 1 && row.innerText.length > 80) {
        // Guard against a wrong row: it must show this exact code.
        return row.innerText.includes(`#${code}`) ? { id: row.querySelector('input[type=checkbox]').id, text: row.innerText.trim().replace(/\s+/g, ' ') } : null;
      }
    }
    return null;
  }, code);
  if (!found) return { error: `No encontré el anuncio ${code} en Mercado Libre. Puede que ya esté cerrado.` };
  return { box: page.locator(`[id="${found.id}"]`), rowText: found.text };
}

// Mercado Libre shows the per-row action in the expanded details: "Pausar publicación" while active,
// "Reactivar publicación" while paused.
async function readState(page, code) {
  const found = await openAndSelect(page, code);
  if (found.error) return { state: 'gone', error: found.error };
  await page.getByRole('button', { name: 'Expandir detalles de la propiedad' }).first().click().catch(() => {});
  await page.waitForTimeout(2500);
  const text = await page.evaluate(code => {
    const t = document.body.innerText.replace(/\s+/g, ' ');
    const i = t.indexOf(`#${code}`);
    return t.slice(Math.max(0, i), i + 900);
  }, code);
  if (/Reactivar publicaci[oó]n/i.test(text)) return { state: 'paused' };
  if (/Pausar publicaci[oó]n/i.test(text)) return { state: 'active' };
  return { state: 'unknown' };
}

async function toolbarButton(page, name) {
  const btn = page.getByRole('button', { name, exact: true }).first();
  await btn.waitFor({ timeout: 10000 });
  return btn;
}

// After the toolbar click Mercado Libre may ask for confirmation; click the matching confirm button.
async function confirmDialog(page, pattern) {
  const dialog = page.locator('[role=dialog], [role=alertdialog]').first();
  try {
    await dialog.waitFor({ state: 'visible', timeout: 6000 });
  } catch {
    return { dialog: false };
  }
  const text = (await dialog.innerText()).trim().replace(/\s+/g, ' ').slice(0, 200);
  const confirm = dialog.getByRole('button', { name: pattern }).last();
  if (!(await confirm.count())) {
    await page.keyboard.press('Escape');
    return { dialog: true, clicked: false, text };
  }
  await confirm.click();
  return { dialog: true, clicked: true, text };
}

const DONE = { pausar: 'pausado', eliminar: 'eliminado', reactivar: 'reactivado' };

async function runAction({ code, port, dryRun, label, buttonName, confirmPattern, expect }) {
  const { browser, context } = await connect(port);
  const page = await context.newPage();
  try {
    const found = await openAndSelect(page, code);
    if (found.error) return { ok: false, message: found.error };
    const before = found.rowText;
    await found.box.check({ force: true });
    await page.waitForTimeout(800);
    const button = await toolbarButton(page, buttonName);
    if (await button.isDisabled()) {
      await found.box.uncheck({ force: true }).catch(() => {});
      return { ok: false, message: `Mercado Libre no permite ${label} este anuncio ahora. Hazlo en Chrome.` };
    }
    if (dryRun) {
      await found.box.uncheck({ force: true });
      return { ok: true, dryRun: true, message: `Prueba: el anuncio ${code} está listo para ${label}.` };
    }
    await button.click();
    const step = await confirmDialog(page, confirmPattern);
    if (step.dialog && !step.clicked) {
      return { ok: false, message: `Mercado Libre mostró un aviso que no pude confirmar: "${step.text}". Termínalo en Chrome.` };
    }
    await page.waitForTimeout(4000);
    // Trust the panel, not the click: read the state again and compare.
    const after = await readState(page, code);
    if (after.state !== expect) {
      return { ok: false, message: `El clic se hizo, pero Mercado Libre muestra el anuncio ${code} como "${after.state}" y esperaba "${expect}". Revísalo en Chrome.` };
    }
    return { ok: true, state: after.state, message: `Listo: ${code} ${DONE[label]} en Mercado Libre.`, dialog: step.text || null, before };
  } catch (err) {
    return { ok: false, message: `No se pudo ${label}: ${err.message.split('\n')[0]}` };
  } finally {
    // A tab that failed stays closed; the page is only a worker, nothing to review.
    await page.close().catch(() => {});
    await browser.close();
  }
}

const pauseListing = (code, { port, dryRun = false } = {}) =>
  runAction({ code, port, dryRun, label: 'pausar', buttonName: 'Pausar', confirmPattern: /pausar|confirmar|continuar|sí/i, expect: 'paused' });

const deleteListing = (code, { port, dryRun = false } = {}) =>
  runAction({ code, port, dryRun, label: 'eliminar', buttonName: 'Eliminar', confirmPattern: /eliminar|confirmar|continuar|sí/i, expect: 'gone' });

const reactivateListing = (code, { port, dryRun = false } = {}) =>
  runAction({ code, port, dryRun, label: 'reactivar', buttonName: 'Reactivar', confirmPattern: /reactivar|confirmar|continuar|sí/i, expect: 'active' });

// Reads the listing row text (title, code, and whatever status Mercado Libre shows there).
async function readListingRow(code, { port } = {}) {
  const { browser, context } = await connect(port);
  const page = await context.newPage();
  try {
    const found = await openAndSelect(page, code);
    return found.error ? { ok: false, message: found.error } : { ok: true, text: found.rowText };
  } finally {
    await page.close().catch(() => {});
    await browser.close();
  }
}

async function readListingState(code, { port } = {}) {
  const { browser, context } = await connect(port);
  const page = await context.newPage();
  try {
    return await readState(page, code);
  } finally {
    await page.close().catch(() => {});
    await browser.close();
  }
}

module.exports = { mlCodeFromUrl, pauseListing, deleteListing, reactivateListing, readListingRow, readListingState };
