const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PROFILE_DIR = path.join(__dirname, '..', '..', 'ml-chrome-profile');
const PORT = 9333;
const CDP_URL = `http://127.0.0.1:${PORT}`;

async function isRunning() {
  try {
    const res = await fetch(`${CDP_URL}/json/version`);
    return res.ok;
  } catch {
    return false;
  }
}

// Launched as a normal Chrome (not via Playwright) so Google sign-in doesn't flag it as automated.
async function openChrome(url = 'https://www.mercadolibre.com.do/') {
  if (await isRunning()) {
    // Chrome ya está abierto: abre una nueva pestaña con Mercado Libre
    try {
      const { browser, context } = await connect();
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
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${PROFILE_DIR}`,
    '--no-first-run',
    '--no-default-browser-check',
    url
  ], { detached: true, stdio: 'ignore' });
  child.unref();

  for (let i = 0; i < 30; i++) {
    if (await isRunning()) return { alreadyOpen: false };
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error('Chrome no respondió. Ciérralo si ya estaba abierto con este perfil y vuelve a intentar.');
}

async function connect() {
  if (!(await isRunning())) throw new Error('Primero abre Chrome desde la app e inicia sesión en Mercado Libre');
  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  return { browser, context };
}

async function isLoggedIn() {
  if (!(await isRunning())) return false;
  const { browser, context } = await connect();
  try {
    const cookies = await context.cookies('https://www.mercadolibre.com.do');
    return cookies.some(c => c.name === 'orgnickp' || c.name === 'ssid');
  } finally {
    // Disconnects Playwright only; the user's Chrome window stays open.
    await browser.close();
  }
}

async function clearMercadoLibreCookies() {
  if (!(await isRunning())) return false;
  const { browser, context } = await connect();
  try {
    await context.clearCookies({ origins: ['https://www.mercadolibre.com.do', 'https://mercadolibre.com.do'] });
    return true;
  } finally {
    await browser.close();
  }
}

module.exports = { openChrome, connect, isRunning, isLoggedIn, clearMercadoLibreCookies };
