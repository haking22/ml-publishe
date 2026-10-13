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
  await page.waitForTimeout(600);
  await search.click();
  await search.fill(code);
  await search.press('Enter');
  // Wait for the row (or an empty result) instead of a fixed pause; the list can be slow to load.
  await page.waitForFunction(code => document.body.innerText.includes(`#${code}`) || /\b0 publicaciones\b/.test(document.body.innerText), code, { timeout: 25000 }).catch(() => {});
  await page.waitForTimeout(400);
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
  // The "Estado" column of the row says "Pausada" for a paused listing.
  if (/\bPausada\b/.test(found.rowText || '')) return { state: 'paused' };
  await page.getByRole('button', { name: 'Expandir detalles de la propiedad' }).first().click().catch(() => {});
  await page.waitForTimeout(1000);
  const text = await page.evaluate(code => {
    const t = document.body.innerText.replace(/\s+/g, ' ');
    const i = t.indexOf(`#${code}`);
    return t.slice(Math.max(0, i), i + 900);
  }, code);
  // A paused listing shows "Pausada" and the action "Activar publicación" (older panels said "Reactivar").
  if (/\bPausada\b|(Re)?activar publicaci[oó]n/i.test(text)) return { state: 'paused' };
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
  // The page has more than one [role=dialog] (the account menu is another): take the one that holds the confirm button.
  const dialog = page.locator('[role=dialog], [role=alertdialog]').filter({ has: page.getByRole('button', { name: pattern }) }).last();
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
    await page.waitForTimeout(250);
    const button = await toolbarButton(page, buttonName);
    if (await button.isDisabled()) {
      await found.box.uncheck({ force: true }).catch(() => {});
      // A button that is off because the listing is already in the wanted state is a success, not an error.
      const now = await readState(page, code);
      if (now.state === expect) return { ok: true, state: now.state, message: `El anuncio ${code} ya estaba ${DONE[label]}.` };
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
    await page.waitForTimeout(1500);
    // Trust the panel, not the click. Mercado Libre applies the change in the background ("Proceso en curso"),
    // so read the state again every few seconds before calling it a failure.
    let after = await readState(page, code);
    for (let attempt = 0; attempt < 10 && after.state !== expect; attempt++) {
      await page.waitForTimeout(3000);
      after = await readState(page, code);
    }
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

const blockedError = message => Object.assign(new Error(message), { blocked: true });
const stoppedError = () => Object.assign(new Error('Detenido por el usuario'), { stopped: true });
const BLOCKED_URL = /captcha|account-verification|\/login|authentication/i;
const CAPTCHA_WAIT_MS = 15 * 60 * 1000;

// A verification can show up as a redirect or as a challenge inside the page itself.
async function isBlocked(page) {
  if (BLOCKED_URL.test(page.url())) return true;
  return page.evaluate(() => {
    const t = document.body?.innerText || '';
    return t.length < 1500 && /no soy un robot|i'm not a robot|captcha|verifica que eres/i.test(t);
  }).catch(() => false);
}

// When Mercado Libre asks for a captcha: tell the user, bring the tab forward and keep checking the SAME tab
// until it is gone. Then the caller goes on by itself.
async function waitForCaptchaCleared(page, { onCaptcha = () => {}, shouldStop = () => false, timeoutMs = CAPTCHA_WAIT_MS } = {}) {
  if (!(await isBlocked(page))) return false;
  await page.bringToFront().catch(() => {});
  onCaptcha({ state: 'pending', message: 'Mercado Libre pidió un captcha. Resuélvelo en la pestaña de Chrome que se abrió; continúo solo cuando lo detecte resuelto.' });
  const started = Date.now();
  while (await isBlocked(page)) {
    if (shouldStop()) throw stoppedError();
    if (Date.now() - started > timeoutMs) throw blockedError('El captcha no se resolvió en 15 minutos. Resuélvelo en Chrome y vuelve a intentar.');
    await page.waitForTimeout(2000);
  }
  onCaptcha({ state: 'solved', message: 'Captcha resuelto. Continúo.' });
  return true;
}

// goto that survives a verification page: after the user clears it, it opens the wanted page again.
async function gotoGuarded(page, url, options, handlers) {
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.goto(url, options);
    if (!(await waitForCaptchaCleared(page, handlers))) return;
  }
}

// One Chrome tab and connection reused for a whole run; closed with close().
async function openListingSession(port) {
  const { browser, context } = await connect(port);
  const page = await context.newPage();
  return {
    page,
    close: async () => {
      await page.close().catch(() => {});
      await browser.close();
    }
  };
}

// Reads every ACTIVE listing of the seller (code, title, clean url). Read-only: it only filters and pages the list.
async function readActiveListings(session, { onPage = () => {}, onCaptcha, shouldStop = () => false } = {}) {
  const { page } = session;
  const handlers = { onCaptcha, shouldStop };
  await gotoGuarded(page, LIST_URL, { waitUntil: 'domcontentloaded', timeout: 45000 }, handlers);
  await page.waitForFunction(() => /\b\d[\d.,]*\s+publicaciones?\b/.test(document.body.innerText), null, { timeout: 30000 });
  await page.waitForTimeout(1500);

  // Filter to active listings only.
  await page.getByText('Filtrar y ordenar').first().click();
  // Click "Activas" only when it is not already on: clicking an option that is on would switch the filter off.
  const activas = page.getByText('Activas', { exact: true }).first();
  const activasOn = await activas.evaluate(el => {
    const holder = el.closest('label,[role=checkbox],[role=radio],[role=option],li') || el;
    const aria = holder.getAttribute('aria-checked') ?? el.getAttribute('aria-checked');
    if (aria === 'true' || aria === 'false') return aria === 'true';
    const input = holder.querySelector('input[type=checkbox],input[type=radio]');
    return input ? input.checked : null;
  }).catch(() => null);
  if (activasOn === null) throw new Error('No pude leer si el filtro "Activas" está marcado. No sigo para no comparar publicaciones pausadas.');
  if (!activasOn) await activas.click();
  // The apply button is "Filtrar" (with an invisible character); "Filtrar y ordenar" is the one that opens the panel.
  await page.getByRole('button', { name: /^Filtrar​?$/ }).click();
  await page.waitForTimeout(2500);
  const totalText = await page.evaluate(() => (document.body.innerText.match(/\b\d[\d.,]*\s+publicaciones?\b/) || [])[0] || null);

  const readRows = () => page.evaluate(() => {
    const out = new Map();
    for (const a of document.querySelectorAll('a[href]')) {
      const m = a.href.match(/MRD-?(\d{6,})/i);
      if (!m || a.id.includes('nav') || out.has(m[1])) continue;
      let row = a;
      for (let i = 0; i < 14 && row.parentElement; i++) {
        row = row.parentElement;
        if (row.querySelectorAll('input[type=checkbox]').length === 1 && row.innerText.length > 80) break;
      }
      const lines = row.innerText.split('\n').map(s => s.trim()).filter(Boolean);
      const title = lines.find(l => l !== 'Seleccionar publicación' && !l.startsWith('#')) || '';
      out.set(m[1], { code: m[1], title, url: a.href.split('?')[0] });
    }
    return [...out.values()];
  });

  const all = new Map();
  for (let pageNumber = 1; pageNumber <= 60; pageNumber++) {
    if (shouldStop()) break;
    await waitForCaptchaCleared(page, handlers);
    const rows = await readRows();
    for (const r of rows) all.set(r.code, r);
    onPage({ page: pageNumber, found: all.size });
    const next = page.getByRole('link', { name: 'Siguiente' }).first();
    if (!(await next.count()) || (await next.getAttribute('aria-disabled')) === 'true') break;
    const firstCode = rows[0]?.code;
    await next.click();
    await page.waitForFunction(code => {
      const a = [...document.querySelectorAll('a[href]')].find(x => /MRD-?\d{6,}/i.test(x.href) && !x.id.includes('nav'));
      return a && !a.href.includes(code);
    }, firstCode, { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(600);
  }
  return { listings: [...all.values()], totalText };
}

// Reads the public page of one listing in the user's Chrome (a plain request lands on a verification page).
async function readListingDescription(session, listing, { onCaptcha, shouldStop } = {}) {
  const { page } = session;
  await gotoGuarded(page, listing.url, { waitUntil: 'domcontentloaded', timeout: 45000 }, { onCaptcha, shouldStop });
  await page.waitForTimeout(1200);
  return page.evaluate(() => document.body.innerText);
}

module.exports = { mlCodeFromUrl, pauseListing, deleteListing, reactivateListing, readListingRow, readListingState, readActiveListings, readListingDescription, openListingSession, waitForCaptchaCleared };
