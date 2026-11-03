const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');

const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PROFILE_DIR = process.env.CHROME_PROFILE_DIR || path.join(__dirname, '..', '..', 'ml-chrome-profile');
// Extra launch flags for containers, e.g. "--no-sandbox --disable-dev-shm-usage".
const EXTRA_FLAGS = (process.env.CHROME_FLAGS || '').split(/\s+/).filter(Boolean);
// Each user gets their own Chrome profile and debugging port, so each keeps their own Mercado Libre login.
// User 1 keeps the original profile and port, so its existing session is not lost.
const PORT = 9333;
const CONNECT_TIMEOUT_MS = Number(process.env.CHROME_CONNECT_TIMEOUT_MS) || 10000;
function portFor(userId) {
  const id = Number(userId) || 1;
  return id === 1 ? PORT : 9400 + id;
}
function profileFor(userId) {
  const id = Number(userId) || 1;
  return id === 1 ? PROFILE_DIR : path.join(path.dirname(PROFILE_DIR), `${path.basename(PROFILE_DIR)}-u${id}`);
}

async function isRunning(port = PORT) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(3000) });
    return res.ok;
  } catch {
    return false;
  }
}

// Launched as a normal Chrome (not via Playwright) so Google sign-in doesn't flag it as automated.
async function openChrome(userId = 1, url = 'https://www.mercadolibre.com.do/') {
  const port = portFor(userId);
  if (await isRunning(port)) {
    // Chrome ya está abierto: abre una nueva pestaña con Mercado Libre
    try {
      const { browser, context } = await connect(port);
      try {
        const page = await context.newPage();
        await page.goto(url);
      } finally {
        await browser.close();
      }
    } catch (err) {
      console.error('Error al abrir pestaña:', err.message);
    }
    return { alreadyOpen: true };
  }
  // Chrome no está abierto: iniciarlo con Mercado Libre
  const child = spawn(CHROME, [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profileFor(userId)}`,
    '--no-first-run',
    '--no-default-browser-check',
    ...EXTRA_FLAGS,
    url
  ], { detached: true, stdio: 'ignore' });
  child.unref();

  for (let i = 0; i < 30; i++) {
    if (await isRunning(port)) return { alreadyOpen: false };
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error('Chrome no respondió. Ciérralo si ya estaba abierto con este perfil y vuelve a intentar.');
}

// Chrome with every window closed keeps running but refuses Playwright's first command
// ("Browser context management is not supported"); one blank tab is enough for it to connect.
async function ensureOpenTab(port) {
  try {
    const base = `http://127.0.0.1:${port}`;
    const tabs = await (await fetch(`${base}/json/list`, { signal: AbortSignal.timeout(3000) })).json();
    if (!tabs.some(tab => tab.type === 'page')) {
      await fetch(`${base}/json/new?about:blank`, { method: 'PUT', signal: AbortSignal.timeout(3000) });
    }
  } catch {
    // The connection attempt below reports the real problem.
  }
}

async function connect(port = PORT) {
  if (!(await isRunning(port))) throw new Error('Primero abre Chrome desde la app e inicia sesión en Mercado Libre');
  await ensureOpenTab(port);
  // Chrome sometimes refuses a new CDP session for a moment (seen as "Browser context management is not supported"); try again before failing.
  for (let attempt = 1; ; attempt++) {
    try {
      // A healthy Chrome connects in under a second. When it answers HTTP but never opens the DevTools
      // connection it is hung, and waiting the default 30 s per try only delays telling the user.
      const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: CONNECT_TIMEOUT_MS });
      return { browser, context: browser.contexts()[0] };
    } catch (err) {
      if (err.name === 'TimeoutError') {
        // A busy Chrome can miss one try and answer the next, so only a second timeout counts as hung.
        if (attempt < 2) continue;
        const hung = new Error('Chrome no responde. Ciérralo y vuelve a abrirlo desde la app.');
        hung.chromeUnresponsive = true;
        throw hung;
      }
      if (attempt >= 3 || !/Browser context management is not supported/.test(err.message)) throw err;
      await new Promise(r => setTimeout(r, 500 * attempt));
    }
  }
}

// A cookie is no proof of a login: `ssid` is also set for an anonymous visitor. Mercado Libre itself decides:
// asked for the page where listings start, it answers a signed-in browser directly and sends everyone else to the login.
const SESSION_PROBE_URL = 'https://www.mercadolibre.com.do/syi/core/list';
const SESSION_PROBE_TIMEOUT_MS = 15000;
// A fresh answer is reused briefly: the page polls this status and every batch, sync and listing action asks for it.
const SESSION_CACHE_MS = 15000;
const sessionCache = new Map();

// 'in' | 'out' | 'unknown' from the probe's response. Only a redirect to the login counts as 'out';
// a challenge page or a server error says nothing about the session, so it must not block a batch.
function sessionFromProbe(status, location = '') {
  if (status >= 300 && status < 400) return /\/(login|registration)(\/|\?|$)/i.test(location) ? 'out' : 'in';
  if (status >= 200 && status < 300) return 'in';
  return 'unknown';
}

async function checkSession(context) {
  try {
    const res = await context.request.get(SESSION_PROBE_URL, { maxRedirects: 0, timeout: SESSION_PROBE_TIMEOUT_MS, failOnStatusCode: false });
    return sessionFromProbe(res.status(), res.headers().location || '');
  } catch {
    return 'unknown';
  }
}

async function sessionState(port = PORT) {
  if (!(await isRunning(port))) return 'out';
  const cached = sessionCache.get(port);
  if (cached && Date.now() - cached.at < SESSION_CACHE_MS) return cached.state;
  const { browser, context } = await connect(port);
  try {
    const state = await checkSession(context);
    sessionCache.set(port, { state, at: Date.now() });
    return state;
  } finally {
    // Disconnects Playwright only; the user's Chrome window stays open.
    await browser.close();
  }
}

// Not knowing is not a reason to stop: only a confirmed logout is.
async function isLoggedIn(port = PORT) {
  return (await sessionState(port)) !== 'out';
}

async function clearMercadoLibreCookies(port = PORT) {
  if (!(await isRunning(port))) return false;
  const { browser, context } = await connect(port);
  try {
    await context.clearCookies({ origins: ['https://www.mercadolibre.com.do', 'https://mercadolibre.com.do'] });
    sessionCache.delete(port);
    return true;
  } finally {
    await browser.close();
  }
}

function launchDedicated(port, profileDir, url = 'https://www.mercadolibre.com.do/') {
  const child = spawn(CHROME, [`--remote-debugging-port=${port}`, `--user-data-dir=${profileDir}`, '--no-first-run', '--no-default-browser-check', ...EXTRA_FLAGS, url], { detached: true, stdio: 'ignore' });
  child.unref();
}

module.exports = { ensureOpenTab, openChrome, connect, isRunning, isLoggedIn, sessionState, sessionFromProbe, checkSession,clearMercadoLibreCookies, launchDedicated, portFor, profileFor };
