const { connect, isRunning, portFor, newBackgroundPage } = require('./chrome');

const CRM_HOST = /^crm[\w-]*\.plusval\.com\.do$/;

// Closes a tab this code opened. Closing the last tab of a Chrome window would close the user's Chrome,
// so when it is the only one it is blanked and left open instead.
async function closeOwnPage(context, page) {
  const others = context.pages().filter(p => p !== page);
  if (others.length) await page.close().catch(() => {});
  else await page.goto('about:blank').catch(() => {});
}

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

// The same endpoint the CRM list calls as it scrolls (25 rows at a time, about 3 s each). Asked directly it
// returns 200 rows per call, so reading the list takes about a second instead of walking the page.
const CRM_API = 'https://apiv2.plusval.com.do/api/v2/properties/filtered';
const CRM_API_PAGE_SIZE = 200;

// Reads the new IDs from the CRM API with the session the page already has. Returns null whenever the API
// cannot be used (no token, error, unexpected shape), so the caller falls back to scrolling the page.
async function idsFromCrmApi(page, auth, needed, exclude) {
  if (!auth) return null;
  const found = [];
  try {
    let last = 1;
    for (let pageNo = 1; pageNo <= last && found.length < needed; pageNo++) {
      const body = await page.evaluate(async ({ url, auth, pageNo, size }) => {
        const res = await fetch(`${url}?user_id=0&page=${pageNo}&status=1&limit=${size}`, { headers: { Authorization: auth } });
        return res.ok ? res.json() : null;
      }, { url: CRM_API, auth, pageNo, size: CRM_API_PAGE_SIZE });
      const rows = body?.results?.data;
      if (!Array.isArray(rows) || (pageNo === 1 && !rows.length)) return null;
      last = Number(body.results.last_page) || 1;
      for (const row of rows) {
        const id = String(row.id);
        if (!exclude.has(id) && !found.includes(id) && found.length < needed) found.push(id);
      }
    }
    return found;
  } catch {
    return null;
  }
}

// The CRM list loads more rows as the page scrolls, so keep scrolling until enough new IDs appear.
async function listCrmPropertyIds(userId, listUrl, needed, exclude = new Set()) {
  const port = portFor(userId);
  if (!(await isRunning(port))) throw new Error('Abre Chrome desde la app e inicia sesión en el CRM primero');

  const { browser, context } = await connect(port);
  // Reads the CRM list the user already has open, without reloading it; opens one only when none is open.
  const openList = context.pages().find(p => isCrmListUrl(p.url()));
  const page = openList || await newBackgroundPage(browser, context);
  // The token the CRM itself sends is only kept in memory, to ask the API below; it is never logged.
  let auth = null;
  if (!openList) page.on('request', req => { if (!auth && req.url().startsWith(CRM_API)) auth = req.headers().authorization || null; });
  try {
    if (!openList) {
      await page.goto(listUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForFunction(() => /ID:\s*\d+/.test(document.body.innerText), null, { timeout: 30000 }).catch(() => {});
      // A list the user already has open may carry their own filters, so only a list this code opened is read by API.
      const viaApi = await idsFromCrmApi(page, auth, needed, exclude);
      if (viaApi) return viaApi;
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
    if (!openList) await closeOwnPage(context, page);
    // Disconnects Playwright only; the user's Chrome window stays open.
    await browser.close();
  }
}

const PHOTO_HOST = 'cdn.plusval.com.do';

// The CRM "Imágenes" tab shows "-thumb" files; the same name ending in "-full" is the original size.
function fullPhotoUrl(src) {
  try {
    const url = new URL(src);
    if (url.hostname !== PHOTO_HOST || !url.pathname.startsWith('/properties/')) return null;
    url.pathname = url.pathname.replace(/-thumb(\.\w+)$/, '-full$1');
    return url.href;
  } catch {
    return null;
  }
}

// Cover (the starred photo) first, then the rest in CRM order; photos from other hosts and repeats are dropped.
function orderCrmPhotos(items) {
  // Only real photos count, so a starred element that is not a photo cannot take the cover's place.
  const photos = items.map(item => ({ url: fullPhotoUrl(item.src), favorite: item.favorite })).filter(photo => photo.url);
  const cover = photos.find(photo => photo.favorite);
  const ordered = cover ? [cover, ...photos.filter(photo => photo !== cover)] : photos;
  return [...new Set(ordered.map(photo => photo.url))];
}

// The CRM subdomain the user already has open in this Chrome; crmv3 when none is.
function crmHostIn(context) {
  for (const page of context.pages()) {
    try {
      const { hostname } = new URL(page.url());
      if (CRM_HOST.test(hostname)) return hostname;
    } catch { /* about:blank and similar */ }
  }
  return 'crmv3.plusval.com.do';
}

// Reads the photos of one property from its CRM "Imágenes" tab, in the Chrome the user is already signed in to.
async function readCrmImages(context, id, host = crmHostIn(context)) {
  // Read in a window of its own (minimized), so publishing never opens a tab in front of the user.
  const page = await newBackgroundPage(context.browser?.(), context);
  try {
    await page.goto(`https://${host}/propiedades/${id}`, { waitUntil: 'domcontentloaded', timeout: 45000 });
    // A membership reminder can cover the page; "Lo haré más tarde" only dismisses it. It is skipped quickly when absent.
    const later = page.getByText('Lo haré más tarde', { exact: false }).first();
    await later.waitFor({ state: 'visible', timeout: 1500 }).then(() => later.click()).catch(() => {});
    await page.getByRole('button', { name: /^Im[aá]genes$/i }).click({ timeout: 20000 });
    await page.waitForSelector(`.img-wrapper img[src*="${PHOTO_HOST}/properties/"]`, { timeout: 20000 });
    const items = await page.$$eval('.img-wrapper', wrappers => wrappers.map(w => ({
      src: w.querySelector('img')?.currentSrc || w.querySelector('img')?.src || '',
      favorite: w.classList.contains('favorite')
    })));
    return orderCrmPhotos(items);
  } finally {
    await closeOwnPage(context, page);
  }
}

module.exports = { isCrmListUrl, idsFromText, idsFromCrmApi, listCrmPropertyIds, fullPhotoUrl, orderCrmPhotos, crmHostIn, readCrmImages, closeOwnPage };
