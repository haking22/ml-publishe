const { connect, newBackgroundPage, showWindow } = require('./chrome');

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
        if (!row.innerText.includes(`#${code}`)) return null;
        // The first cell holds the title and one checkbox; the "Pausada" badge is in a later column of the same row,
        // so the text is taken from the widest ancestor that still holds only this listing's code.
        let whole = row;
        for (let k = 0; k < 8 && whole.parentElement && whole.parentElement !== document.body; k++) {
          const codes = new Set([...whole.parentElement.querySelectorAll('a[href]')].map(x => (x.href.match(/MRD-?(\d{6,})/i) || [])[1]).filter(Boolean));
          if (codes.size > 1) break;
          whole = whole.parentElement;
        }
        return { id: row.querySelector('input[type=checkbox]').id, text: whole.innerText.trim().replace(/\s+/g, ' ') };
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
  const text = found.box ? await found.box.evaluate((el, code) => {
    let row = el;
    for (let k = 0; k < 14 && row.parentElement; k++) {
      row = row.parentElement;
      if (row.innerText.includes(`#${code}`) && row.innerText.length > 80) break;
    }
    for (let k = 0; k < 8 && row.parentElement && row.parentElement !== document.body; k++) {
      const codes = new Set([...row.parentElement.querySelectorAll('a[href]')].map(x => (x.href.match(/MRD-?(\d{6,})/i) || [])[1]).filter(Boolean));
      if (codes.size > 1) break;
      row = row.parentElement;
    }
    return row.innerText.replace(/\s+/g, ' ');
  }, code) : '';
  // A paused listing shows "Pausada" and the action "Activar publicación" (older panels said "Reactivar").
  if (/\bPausada\b|(Re)?activar publicaci[oó]n/i.test(text)) return { state: 'paused' };
  if (/Pausar publicaci[oó]n/i.test(text)) return { state: 'active' };
  return { state: 'unknown' };
}

// `name` is a string matched exactly, or a RegExp when the panel has used more than one label for the same button.
async function toolbarButton(page, name) {
  const btn = page.getByRole('button', name instanceof RegExp ? { name } : { name, exact: true }).first();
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

// Reads of the listing's state after a click, three seconds apart, before the action is judged.
const VERIFY_RETRIES = 3;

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
    held = { browser, page: await newBackgroundPage(browser, context), timer: null };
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
    let found = await openAndSelect(page, code);
    if (found.error) {
      // Deleting something Mercado Libre says is not there: the goal is met, so it is not a failure.
      if (expect === 'gone' && found.notFound) {
        keep = true;
        return { ok: true, alreadyGone: true, state: 'gone', message: `El anuncio ${code} ya no aparece en Mercado Libre: ya estaba eliminado.` };
      }
      // A clean list that simply lacks the listing leaves the tab fine to reuse; a timeout or captcha does not.
      keep = Boolean(found.notFound);
      return { ok: false, notFound: Boolean(found.notFound), message: found.error };
    }
    const before = found.rowText;
    // The row already says "Pausada": nothing to click, and the inventory can record it right away.
    if (expect === 'paused' && /\bPausada\b/.test(before)) {
      keep = true;
      return { ok: true, state: 'paused', message: `El anuncio ${code} ya estaba ${DONE[label]}.` };
    }
    // The row already says "Activa" and not "Pausada": it is live, nothing to reactivate.
    if (expect === 'active' && /\bActiva\b/.test(before) && !/\bPausada\b/.test(before)) {
      keep = true;
      return { ok: true, state: 'active', message: `El anuncio ${code} ya estaba activo.` };
    }
    try {
      await found.box.check({ force: true });
    } catch (err) {
      // The list can re-render right after the previous action and flip the checkbox back: load it again once.
      if (!/did not change its state/.test(err.message)) throw err;
      found = await openAndSelect(page, code, { fresh: true });
      if (found.error) return { ok: false, message: found.error };
      await found.box.check({ force: true });
    }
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
    for (let attempt = 0; attempt < VERIFY_RETRIES && after.state !== expect; attempt++) {
      await page.waitForTimeout(3000);
      after = await readState(page, code);
    }
    if (after.state !== expect) {
      if (expect === 'gone') {
        return { ok: false, message: `El clic se hizo, pero Mercado Libre muestra el anuncio ${code} como "${after.state}" y esperaba "${expect}". Revísalo en Chrome.` };
      }
      // Mercado Libre took the click and the confirmation, but its panel can show the old state (or lose the listing from
      // the list) for minutes. Checked afterwards, nearly all of these turned out done, and waiting out the lag cost
      // over a minute per listing and halted batches. So the action counts as done, flagged as unconfirmed.
      keep = true;
      return {
        ok: true,
        unconfirmed: true,
        state: expect,
        seen: after.state,
        message: `Se envió ${label} el anuncio ${code}, pero Mercado Libre aún lo muestra como "${after.state}". Suele tardar unos minutos en reflejarse; confírmalo en Chrome si no cambia.`,
        dialog: step.text || null,
        before
      };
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

// Newer panels label the action "Activar", older ones "Reactivar"; either is the same button.
const reactivateListing = (code, { port, dryRun = false } = {}) =>
  runAction({ code, port, dryRun, label: 'reactivar', buttonName: /^(re)?activar$/i, confirmPattern: /activar|confirmar|continuar|sí/i, expect: 'active' });

async function readListingState(code, { port } = {}) {
  const { browser, context } = await connect(port);
  const page = await newBackgroundPage(browser, context);
  try {
    return await readState(page, code);
  } finally {
    await page.close().catch(() => {});
    await browser.close();
  }
}

// Whether Mercado Libre still lists this code, active or paused. Read-only: it only searches the list.
// 'absent' is said only after a clean load answered "0 publicaciones"; any other failure is 'unknown'.
async function checkListingPresence(page, code) {
  const found = await openAndSelect(page, code);
  if (found.box) return 'present';
  return found.notFound ? 'absent' : 'unknown';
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
  await showWindow(page);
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
  const page = await newBackgroundPage(browser, context);
  return {
    page,
    close: async () => {
      await page.close().catch(() => {});
      await browser.close();
    }
  };
}

// Whether a filter option in the "Filtrar y ordenar" panel is on; null when the panel does not say.
const filterIsOn = option => option.evaluate(el => {
  const holder = el.closest('label,[role=checkbox],[role=radio],[role=option],li') || el;
  const aria = holder.getAttribute('aria-checked') ?? el.getAttribute('aria-checked');
  if (aria === 'true' || aria === 'false') return aria === 'true';
  const input = holder.querySelector('input[type=checkbox],input[type=radio]');
  return input ? input.checked : null;
}).catch(() => null);

// Reads every listing of the seller in one state: 'active' (default) or 'paused' (code, title, clean url).
// Read-only: it only filters and pages the list.
async function readListingsByStatus(session, { status = 'active', onPage = () => {}, onCaptcha, shouldStop = () => false } = {}) {
  const { page } = session;
  const handlers = { onCaptcha, shouldStop };
  await gotoGuarded(page, LIST_URL, { waitUntil: 'domcontentloaded', timeout: 45000 }, handlers);
  await page.waitForFunction(() => /\b\d[\d.,]*\s+publicaciones?\b/.test(document.body.innerText), null, { timeout: 30000 });
  await page.waitForTimeout(1500);

  // Filter to the wanted state only.
  await page.getByText('Filtrar y ordenar').first().click();
  // An option is clicked only when it is not already in the wanted position: clicking one that is on would switch it off.
  const setOption = async (option, want, name) => {
    const on = await filterIsOn(option);
    if (on === null) throw new Error(`No pude leer si el filtro "${name}" está marcado. No sigo para no mezclar publicaciones de otro estado.`);
    if (on !== want) await option.click();
  };
  // The tabs at the top of the page ("Todas / Activas ...") use the same words, so only checkboxes of the filter panel count.
  const filterOption = pattern => page.locator('label:has(input[type=checkbox])').filter({ hasText: pattern }).first();
  const activas = filterOption(/^\s*Activas\s*$/);
  if (status === 'paused') {
    // Mercado Libre has called this filter "Pausadas" and "Inactivas"; the active filter must be off so they do not mix.
    await setOption(filterOption(/^\s*(Pausadas|Inactivas)\s*$/), true, 'Pausadas');
    await setOption(activas, false, 'Activas');
  } else {
    await setOption(activas, true, 'Activas');
  }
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
      // The cell above holds the title and one checkbox; the "Pausada" badge sits in a later column of the same row
      // (whose switch is a second checkbox). Climb while the ancestor still holds only this listing's code.
      let whole = row;
      for (let i = 0; i < 8 && whole.parentElement && whole.parentElement !== document.body; i++) {
        const codes = new Set([...whole.parentElement.querySelectorAll('a[href]')].map(x => (x.href.match(/MRD-?(\d{6,})/i) || [])[1]).filter(Boolean));
        if (codes.size > 1) break;
        whole = whole.parentElement;
      }
      out.set(m[1], { code: m[1], title, url: a.href.split('?')[0], paused: /\bPausada\b/.test(whole.innerText) });
    }
    return [...out.values()];
  });

  // The panel says how many listings the filter holds ("1,732 publicaciones"). The page limit follows that total,
  // so a big account is read to the end instead of stopping at a fixed count; without a total, a generous cap.
  const total = parseListingTotal(totalText);
  let maxPages = MAX_LIST_PAGES;
  let reachedEnd = false;
  const all = new Map();
  for (let pageNumber = 1; pageNumber <= maxPages; pageNumber++) {
    if (shouldStop()) break;
    await waitForCaptchaCleared(page, handlers);
    const rows = await readRows();
    if (pageNumber === 1 && total && rows.length) maxPages = Math.min(MAX_LIST_PAGES, Math.ceil(total / rows.length) + 3);
    // A paused read keeps only rows that say "Pausada", so a filter that did not apply never marks active ones.
    for (const r of rows) if (status !== 'paused' || r.paused) all.set(r.code, r);
    onPage({ page: pageNumber, found: all.size });
    const next = page.getByRole('link', { name: 'Siguiente' }).first();
    if (!(await next.count()) || (await next.getAttribute('aria-disabled')) === 'true') { reachedEnd = true; break; }
    const firstCode = rows[0]?.code;
    await next.click();
    await page.waitForFunction(code => {
      const a = [...document.querySelectorAll('a[href]')].find(x => /MRD-?\d{6,}/i.test(x.href) && !x.id.includes('nav'));
      return a && !a.href.includes(code);
    }, firstCode, { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(250);
  }
  // Complete when the read got to the last page. The count is not the test: the panel's total can differ by one
  // from the rows it shows (1,731 rows under "1,732 publicaciones" on a real account).
  const complete = reachedEnd && !shouldStop();
  return { listings: [...all.values()], totalText, total, complete };
}

// Upper bound for one read (30 rows a page: 9,000 listings), only a guard against an endless "Siguiente".
const MAX_LIST_PAGES = 300;

// "1,732 publicaciones" or "1.732 publicaciones" -> 1732.
function parseListingTotal(text) {
  const match = String(text || '').match(/(\d[\d.,]*)\s+publicaciones?/i);
  return match ? Number(match[1].replace(/[.,]/g, '')) : null;
}

const readActiveListings = (session, options = {}) => readListingsByStatus(session, { ...options, status: 'active' });
const readPausedListings = (session, options = {}) => readListingsByStatus(session, { ...options, status: 'paused' });

// Reads the public page of one listing in the user's Chrome (a plain request lands on a verification page).
async function readListingDescription(session, listing, { onCaptcha, shouldStop } = {}) {
  const { page } = session;
  await gotoGuarded(page, listing.url, { waitUntil: 'domcontentloaded', timeout: 45000 }, { onCaptcha, shouldStop });
  // The description (with its "ID: <Plusval id>") renders after the page loads: wait for it, not a fixed 1.2 s.
  await page.waitForFunction(() => /\bID:\s*\d{3,}/.test(document.body?.innerText || ''), null, { timeout: 3000 }).catch(() => {});
  return page.evaluate(() => document.body.innerText);
}

module.exports = { parseListingTotal, mlCodeFromUrl, pauseListing, deleteListing, reactivateListing, readListingState, readActiveListings, readPausedListings, readListingDescription, openListingSession, waitForCaptchaCleared, checkListingPresence };
