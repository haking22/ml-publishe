const { connect, isRunning, portFor } = require('./chrome');

const CRM_HOST = /^crm[\w-]*\.plusval\.com\.do$/;

function isCrmListUrl(url) {
  try {
    const parsed = new URL(url);
    return CRM_HOST.test(parsed.hostname) && /\/propiedades\/?$/.test(parsed.pathname);
  } catch {
    return false;
  }
}

function idsFromText(text) {
  return [...String(text).matchAll(/ID:\s*(\d+)/g)].map(m => m[1]);
}

// The CRM list loads more rows as the page scrolls, so keep scrolling until enough new IDs appear.
async function listCrmPropertyIds(userId, listUrl, needed, exclude = new Set()) {
  const port = portFor(userId);
  if (!(await isRunning(port))) throw new Error('Abre Chrome desde la app e inicia sesión en el CRM primero');

  const { browser, context } = await connect(port);
  // Reads the CRM list the user already has open, without reloading it; opens one only when none is open.
  const openList = context.pages().find(p => isCrmListUrl(p.url()));
  const page = openList || await context.newPage();
  try {
    if (!openList) {
      await page.goto(listUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForFunction(() => /ID:\s*\d+/.test(document.body.innerText), null, { timeout: 30000 }).catch(() => {});
    }

    const found = [], seen = new Set();
    let idle = 0;
    while (found.length < needed && idle < 3) {
      const text = await page.innerText('body');
      if (!seen.size && !idsFromText(text).length) {
        throw new Error('No encontré propiedades en el CRM. Revisa que hayas iniciado sesión en la Chrome de la app.');
      }
      const fresh = idsFromText(text).filter(id => !seen.has(id));
      for (const id of fresh) {
        seen.add(id);
        if (!exclude.has(id) && found.length < needed) found.push(id);
      }
      idle = fresh.length ? 0 : idle + 1;
      if (found.length >= needed) break;

      await page.evaluate(() => {
        window.scrollTo(0, document.body.scrollHeight);
        for (const el of document.querySelectorAll('*')) {
          if (el.scrollHeight > el.clientHeight + 50 && /auto|scroll/.test(getComputedStyle(el).overflowY)) el.scrollTop = el.scrollHeight;
        }
      });
      await page.waitForTimeout(600);
    }
    return found;
  } finally {
    // The user's own CRM tab stays open.
    if (!openList) await page.close().catch(() => {});
    // Disconnects Playwright only; the user's Chrome window stays open.
    await browser.close();
  }
}

module.exports = { isCrmListUrl, idsFromText, listCrmPropertyIds };
