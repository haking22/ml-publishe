const { connect } = require('./chrome');

const LIST_URL = 'https://vendedores.mercadolibre.com.do/publicaciones/listado';
// Mercado Libre redirects the list to /publicaciones and adds the search to the query, so the tab is recognised by this prefix.
const LIST_PREFIX = 'https://vendedores.mercadolibre.com.do/publicaciones';

// Mercado Libre listing codes look like MRD-760757266; the seller panel searches by the number only.
function mlCodeFromUrl(url) {
  const match = String(url || '').match(/MRD-?(\d{6,})/i);
  return match ? match[1] : null;
}

// Finds the listing's row and returns its checkbox. On a page that already shows the list it only searches the
// next code (the list is not loaded again); `fresh` forces a clean load. A search that finds nothing on a reused
// list is repeated on a clean one, so "no encontrado" is only ever said after a fresh load.
// How many listing rows are selected. Other checkboxes on the page (filters, "select all") are not rows and not counted.
const checkedRowCount = () => [...document.querySelectorAll('input[type=checkbox]:checked')].filter(box => {
  let row = box;
  for (let i = 0; i < 14 && row.parentElement; i++) {
    row = row.parentElement;
    if (row.querySelectorAll('input[type=checkbox]').length === 1 && row.innerText.length > 80) return /#\d{6,}/.test(row.innerText);
  }
  return false;
}).length;

async function openAndSelect(page, code, { fresh = false } = {}) {
  const search = page.getByPlaceholder('Buscar por título, código o SKU');
  // A row left selected by an earlier action would be hit by the next toolbar click, so a list with any selection is not reused.
  const reusable = !fresh && page.url().startsWith(LIST_PREFIX) && await search.isVisible().catch(() => false)
    && await page.evaluate(checkedRowCount).then(count => count === 0, () => false);
  if (!reusable) {
    await page.goto(LIST_URL, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await search.waitFor({ timeout: 30000 });
    // Let the full list finish loading first; otherwise it can overwrite the search result.
    await page.waitForFunction(() => /\b\d[\d.,]*\s+publicaciones?\b/.test(document.body.innerText), null, { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(600);
  }
  // fill() focuses the field itself; a click can land on the side menu, which sometimes covers the field.
  await search.fill(code);
  await search.press('Enter');
  // Wait for the row (or an empty result) instead of a fixed pause; the list can be slow to load.
  const result = await page.waitForFunction(code => {
    const text = document.body.innerText;
    if (text.includes(`#${code}`)) return 'row';
    return /\b0 publicaciones\b/.test(text) ? 'empty' : false;
  }, code, { timeout: 25000 }).then(handle => handle.jsonValue(), () => null);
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
  if (!found) {
    if (reusable) return openAndSelect(page, code, { fresh: true });
    // `notFound` is only true when the panel itself answered "0 publicaciones" on a clean load: a timeout or a
    // half-loaded page is an error, never proof that the listing is gone.
    return { error: `No encontré el anuncio ${code} en Mercado Libre. Puede que ya esté cerrado.`, notFound: result === 'empty' };
  }
  return { box: page.locator(`[id="${found.id}"]`), rowText: found.text };
}

// Mercado Libre shows the per-row action in the expanded details: "Pausar publicación" while active,
// "Reactivar publicación" while paused.
async function readState(page, code) {
  const found = await openAndSelect(page, code, { fresh: true });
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

// Watches the listing's row on the current page, without reloading, until it shows the expected state.
// Only "paused" and "active" can be read from the row text; any other expectation returns "unknown" at once.
async function waitForRowState(page, code, expect, timeout) {
  const patterns = { paused: /\bPausada\b/, active: /\bActiva\b/ };
  if (!patterns[expect]) return { state: 'unknown' };
  const ok = await page.waitForFunction(({ code, source }) => {
    const link = [...document.querySelectorAll('a[href]')].find(a => a.href.includes(`MRD-${code}`) && !a.id.includes('nav'));
    let row = link;
    for (let i = 0; row && i < 14; i++, row = row.parentElement) {
      if (row.querySelectorAll('input[type=checkbox]').length === 1 && row.innerText.includes(`#${code}`)) {
        return new RegExp(source).test(row.innerText) && !(source.includes('Activa') && /\bPausada\b/.test(row.innerText));
      }
    }
    return false;
  }, { code, source: patterns[expect].source }, { timeout, polling: 500 }).then(() => true, () => false);
  return { state: ok ? expect : 'unknown' };
}

// One Chrome tab and connection per port, kept between actions so a batch loads the Mercado Libre list once instead of
// once per listing. It closes itself after a quiet minute and is dropped at the first sign of trouble.
const ACTION_SESSION_IDLE_MS = 60 * 1000;
const actionSessions = new Map();

async function dropActionSession(port) {
  const held = actionSessions.get(port);
  if (!held) return;
  actionSessions.delete(port);
  clearTimeout(held.timer);
  await held.page.close().catch(() => {});
  await held.browser.close().catch(() => {});
}

async function acquireActionSession(port) {
  let held = actionSessions.get(port);
  if (held && (held.page.isClosed() || !held.browser.isConnected())) {
    await dropActionSession(port);
    held = null;
  }
  if (!held) {
    const { browser, context } = await connect(port);
    held = { browser, page: await context.newPage(), timer: null };
    actionSessions.set(port, held);
  }
  clearTimeout(held.timer);
  return held;
}

function releaseActionSession(port) {
  const held = actionSessions.get(port);
  if (!held) return;
  held.timer = setTimeout(() => dropActionSession(port), ACTION_SESSION_IDLE_MS);
  held.timer.unref?.();
}

// The toolbar button is off until the selection registers; wait for it briefly instead of a fixed pause.
async function waitUntilEnabled(button, ms = 1500) {
  for (let waited = 0; waited < ms && await button.isDisabled(); waited += 100) await button.page().waitForTimeout(100);
}

async function runAction({ code, port, dryRun, label, buttonName, confirmPattern, expect }) {
  const { page } = await acquireActionSession(port);
  // The tab is kept for the next listing only when this one ended cleanly; anything odd closes it.
  let keep = false;
  try {
    const found = await openAndSelect(page, code);
    if (found.error) {
      // Deleting something Mercado Libre says is not there: the goal is met, so it is not a failure.
      if (expect === 'gone' && found.notFound) {
        keep = true;
        return { ok: true, alreadyGone: true, state: 'gone', message: `El anuncio ${code} ya no aparece en Mercado Libre: ya estaba eliminado.` };
      }
      // A clean list that simply lacks the listing leaves the tab fine to reuse; a timeout or captcha does not.
      keep = Boolean(found.notFound);
      return { ok: false, message: found.error };
    }
    const before = found.rowText;
    // The row already says "Pausada": nothing to click, and the inventory can record it right away.
    if (expect === 'paused' && /\bPausada\b/.test(before)) {
      keep = true;
      return { ok: true, state: 'paused', message: `El anuncio ${code} ya estaba ${DONE[label]}.` };
    }
    await found.box.check({ force: true });
    const button = await toolbarButton(page, buttonName);
    await waitUntilEnabled(button);
    // The toolbar acts on everything selected, so exactly one row must be: this one.
    const selected = await page.evaluate(checkedRowCount);
    if (selected !== 1) {
      await found.box.uncheck({ force: true }).catch(() => {});
      return { ok: false, message: `Había ${selected} anuncios seleccionados en Mercado Libre y esperaba 1: no se tocó nada.` };
    }
    if (await button.isDisabled()) {
      await found.box.uncheck({ force: true }).catch(() => {});
      // A button that is off because the listing is already in the wanted state is a success, not an error.
      const now = await readState(page, code);
      if (now.state === expect) { keep = true; return { ok: true, state: now.state, message: `El anuncio ${code} ya estaba ${DONE[label]}.` }; }
      return { ok: false, message: `Mercado Libre no permite ${label} este anuncio ahora. Hazlo en Chrome.` };
    }
    if (dryRun) {
      await found.box.uncheck({ force: true });
      keep = true;
      return { ok: true, dryRun: true, message: `Prueba: el anuncio ${code} está listo para ${label}.` };
    }
    await button.click();
    const step = await confirmDialog(page, confirmPattern);
    if (step.dialog && !step.clicked) {
      return { ok: false, message: `Mercado Libre mostró un aviso que no pude confirmar: "${step.text}". Termínalo en Chrome.` };
    }
    // Trust the panel, not the click. The row usually changes in place within a few seconds, which is far cheaper
    // than reloading the list; only when it does not, reload and read again every few seconds before calling it a failure.
    let after = await waitForRowState(page, code, expect, 8000);
    if (after.state !== expect) after = await readState(page, code);
    for (let attempt = 0; attempt < 10 && after.state !== expect; attempt++) {
      await page.waitForTimeout(3000);
      after = await readState(page, code);
    }
    if (after.state !== expect) {
      return { ok: false, message: `El clic se hizo, pero Mercado Libre muestra el anuncio ${code} como "${after.state}" y esperaba "${expect}". Revísalo en Chrome.` };
    }
    keep = true;
    return { ok: true, state: after.state, message: `Listo: ${code} ${DONE[label]} en Mercado Libre.`, dialog: step.text || null, before };
  } catch (err) {
    return { ok: false, message: `No se pudo ${label}: ${err.message.split('\n')[0]}` };
  } finally {
    if (keep) releaseActionSession(port); else await dropActionSession(port);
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
