const { test, describe, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { ensureOpenTab } = require('../src/browser/chrome');

// Replaces fetch with a stub that answers /json/list with `tabs` and records every call.
function stubFetch(tabs, { failList = false } = {}) {
  const calls = [];
  mock.method(globalThis, 'fetch', async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method || 'GET' });
    if (String(url).endsWith('/json/list')) {
      if (failList) throw new Error('connection refused');
      return { json: async () => tabs };
    }
    return { json: async () => ({}) };
  });
  return calls;
}

describe('Chrome with no window open', () => {
  afterEach(() => mock.restoreAll());

  test('opens a blank tab when Chrome has no pages', async () => {
    const calls = stubFetch([]);
    await ensureOpenTab(9402);
    assert.deepEqual(calls.at(-1), { url: 'http://127.0.0.1:9402/json/new?about:blank', method: 'PUT' });
  });

  test('background pages alone do not count as a window', async () => {
    const calls = stubFetch([{ type: 'background_page' }, { type: 'iframe' }]);
    await ensureOpenTab(9402);
    assert.equal(calls.at(-1).method, 'PUT');
  });

  test('leaves Chrome alone when a page is already open', async () => {
    const calls = stubFetch([{ type: 'page' }]);
    await ensureOpenTab(9402);
    assert.equal(calls.some(call => call.method === 'PUT'), false);
  });

  test('a failure reading the tab list does not throw', async () => {
    stubFetch([], { failList: true });
    await assert.doesNotReject(() => ensureOpenTab(9402));
  });
});
