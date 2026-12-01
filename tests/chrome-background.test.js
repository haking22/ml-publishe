const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

// Loads chrome.js fresh with the given environment, because CHROME_BACKGROUND is read when it loads.
function loadChrome(env) {
  const file = require.resolve('../src/browser/chrome');
  const saved = process.env.CHROME_BACKGROUND;
  delete require.cache[file];
  if (env === undefined) delete process.env.CHROME_BACKGROUND; else process.env.CHROME_BACKGROUND = env;
  const chrome = require(file);
  delete require.cache[file];
  if (saved === undefined) delete process.env.CHROME_BACKGROUND; else process.env.CHROME_BACKGROUND = saved;
  return chrome;
}

// A Chrome double that records every CDP command; `fail` makes the named command throw.
function fakeChrome({ fail } = {}) {
  const sent = [];
  const page = { brought: 0, bringToFront: async () => { page.brought++; } };
  const cdp = {
    detached: false,
    send: async (method, params) => {
      sent.push({ method, params });
      if (method === fail) throw new Error('boom');
      if (method === 'Target.createTarget') return { targetId: 'T1' };
      if (method === 'Browser.getWindowForTarget') return { windowId: 7 };
      return {};
    },
    detach: async () => { cdp.detached = true; }
  };
  const normal = { normal: true, bringToFront: async () => {} };
  const browser = { newBrowserCDPSession: async () => cdp };
  const context = { waitForEvent: async () => page, newPage: async () => normal };
  return { sent, page, cdp, normal, browser, context };
}

describe('Work the app does on its own stays out of the way', () => {
  test('opens its own window and minimizes it, never touching the user\'s tabs', async () => {
    const { newBackgroundPage } = loadChrome(undefined);
    const f = fakeChrome();
    const page = await newBackgroundPage(f.browser, f.context);
    assert.equal(page, f.page);
    assert.deepEqual(f.sent.map(c => c.method), ['Target.createTarget', 'Browser.getWindowForTarget', 'Browser.setWindowBounds']);
    assert.equal(f.sent[0].params.newWindow, true);
    assert.equal(f.sent[0].params.background, true, 'created in the background so Chrome does not take the focus');
    assert.deepEqual(f.sent[2].params, { windowId: 7, bounds: { windowState: 'minimized' } });
  });

  test('if the window cannot be minimized it falls back to a normal tab', async () => {
    const { newBackgroundPage } = loadChrome(undefined);
    const f = fakeChrome({ fail: 'Browser.setWindowBounds' });
    const page = await newBackgroundPage(f.browser, f.context);
    assert.equal(page, f.normal);
    assert.equal(f.cdp.detached, true);
  });

  test('CHROME_BACKGROUND=0 opens a normal tab and sends no window commands', async () => {
    const { newBackgroundPage } = loadChrome('0');
    const f = fakeChrome();
    assert.equal(await newBackgroundPage(f.browser, f.context), f.normal);
    assert.deepEqual(f.sent, []);
  });

  test('showWindow restores the minimized window and brings it forward (a captcha needs the user)', async () => {
    const { newBackgroundPage, showWindow } = loadChrome(undefined);
    const f = fakeChrome();
    const page = await newBackgroundPage(f.browser, f.context);
    f.sent.length = 0;
    await showWindow(page);
    assert.deepEqual(f.sent[0], { method: 'Browser.setWindowBounds', params: { windowId: 7, bounds: { windowState: 'normal' } } });
    assert.equal(f.page.brought, 1);
  });

  test('showWindow on an ordinary page only brings it forward', async () => {
    const { showWindow } = loadChrome(undefined);
    const f = fakeChrome();
    await showWindow(f.page);
    assert.deepEqual(f.sent, []);
    assert.equal(f.page.brought, 1);
  });

  test('Chrome is launched so a minimized window is not slowed down', () => {
    const { launchArgs } = loadChrome(undefined);
    const args = launchArgs(9402, '/tmp/profile', 'https://example.test/');
    assert.ok(args.includes('--disable-backgrounding-occluded-windows'));
  });
});
