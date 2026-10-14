const { connect, isRunning, portFor } = require('./chrome');
const { closeOwnPage } = require('./crm');

const PROPERTIES_URL = 'https://app.alterestate.com/properties';
// AlterEstate shows its login form on this same address until it restores the session, which can take several seconds.
const SESSION_WAIT_MS = 25000;

// The properties page headline reads "10 captaciones."
function propertyCountFrom(text) {
  const match = String(text).match(/(\d[\d.,]*)\s+captaci(?:ón|on|ones)/i);
  return match ? Number(match[1].replace(/[.,]/g, '')) : null;
}

// Signed in only when the property list itself is on screen; the login form is not enough to say either way early on.
function sessionFrom(text) {
  const properties = propertyCountFrom(text);
  return { loggedIn: properties !== null, properties };
}

// Read-only check of AlterEstate in the user's Chrome: is it open, is there a session, how many properties are listed.
async function checkAlterEstate(userId) {
  const port = portFor(userId);
  if (!(await isRunning(port))) return { open: false, loggedIn: false, properties: null };

  const { browser, context } = await connect(port);
  // An AlterEstate tab the user already has is reused and left open; otherwise a new one is opened and stays open,
  // so the page never disappears under the user's eyes.
  const existing = context.pages().find(p => /^https:\/\/app\.alterestate\.com\//.test(p.url()));
  const page = existing || await context.newPage();
  try {
    await page.goto(PROPERTIES_URL, { waitUntil: 'domcontentloaded', timeout: 45000 });
    // Returns as soon as the list appears; without a session it waits the full time and the login form stays.
    await page.waitForFunction(() => /captaci/i.test(document.body.innerText), null, { timeout: SESSION_WAIT_MS }).catch(() => {});
    return { open: true, ...sessionFrom(await page.innerText('body')) };
  } finally {
    // Disconnects Playwright only; the user's Chrome window and this tab stay open.
    await browser.close();
  }
}

module.exports = { checkAlterEstate, propertyCountFrom, sessionFrom };
