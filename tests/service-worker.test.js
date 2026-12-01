const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SOURCE = fs.readFileSync(path.join(__dirname, '..', 'public', 'sw.js'), 'utf8');
const ORIGIN = 'https://app.test';

// Runs public/sw.js against a small fake of the service worker environment: an in-memory Cache Storage and a
// network that can be switched off.
function loadWorker() {
  const listeners = {};
  const storage = new Map(); // cache name -> Map(url -> response)
  const net = { online: true };
  const keyOf = request => (typeof request === 'string' ? new URL(request, ORIGIN).href : request.url);
  const caches = {
    async open(name) {
      if (!storage.has(name)) storage.set(name, new Map());
      const cache = storage.get(name);
      return {
        async addAll(urls) { for (const url of urls) cache.set(keyOf(url), { status: 200, from: 'precache' }); },
        async put(request, response) { cache.set(keyOf(request), response); }
      };
    },
    async keys() { return [...storage.keys()]; },
    async delete(name) { return storage.delete(name); },
    async match(request) {
      for (const cache of storage.values()) if (cache.has(keyOf(request))) return cache.get(keyOf(request));
      return undefined;
    }
  };
  const fetchStub = async () => {
    if (!net.online) throw new TypeError('Failed to fetch');
    return { status: 200, redirected: false, from: 'network', clone() { return this; } };
  };
  const self = { addEventListener: (type, fn) => { listeners[type] = fn; }, skipWaiting() {}, clients: { claim() {} } };
  const context = vm.createContext({ self, caches, fetch: fetchStub, URL, Promise });
  vm.runInContext(SOURCE, context);
  return { listeners, storage, net, cacheName: vm.runInContext('CACHE_NAME', context) };
}

// Fires an event the way the browser does: respondWith and waitUntil collect the promises.
async function dispatch(listener, request) {
  const event = { request, responded: undefined, respondWith(promise) { this.responded = promise; }, waitUntil(promise) { this.waited = promise; } };
  listener(event);
  if (event.waited) await event.waited;
  return event;
}

const get = (pathname, destination = '') => ({ method: 'GET', url: ORIGIN + pathname, destination });
const settle = () => new Promise(resolve => setImmediate(resolve));

describe('service worker', () => {
  test('installing keeps the pages of the app and nothing from the API', async () => {
    const { listeners, storage } = loadWorker();
    await dispatch(listeners.install);
    const stored = [...[...storage.values()][0].keys()];
    assert.ok(stored.includes(`${ORIGIN}/login.html`));
    assert.equal(stored.some(url => url.includes('/api/')), false);
  });

  test('an API request is left to the network: not answered, not stored, even when an old copy exists', async () => {
    const { listeners, storage, cacheName } = loadWorker();
    storage.set(cacheName, new Map([[`${ORIGIN}/api/session`, { status: 200, from: 'old copy' }]]));
    for (const api of ['/api/session', '/api/inventory?page=2', '/api/profile']) {
      const event = await dispatch(listeners.fetch, get(api));
      assert.equal(event.responded, undefined, api);
    }
    assert.equal(storage.get(cacheName).size, 1, 'nothing new was stored');
  });

  test('writes are never touched', async () => {
    const { listeners } = loadWorker();
    const event = await dispatch(listeners.fetch, { method: 'POST', url: `${ORIGIN}/index.html`, destination: '' });
    assert.equal(event.responded, undefined);
  });

  test('a page comes from the network first and is kept for when there is no connection', async () => {
    const { listeners, net } = loadWorker();
    await dispatch(listeners.install);
    const online = await dispatch(listeners.fetch, get('/legal/aviso.html', 'document'));
    assert.equal((await online.responded).from, 'network');
    await settle();

    net.online = false;
    const offline = await dispatch(listeners.fetch, get('/legal/aviso.html', 'document'));
    assert.equal((await offline.responded).from, 'network', 'the copy saved while online');
  });

  test('offline, an unknown page falls back to the home page that was kept', async () => {
    const { listeners, net } = loadWorker();
    await dispatch(listeners.install);
    net.online = false;
    const event = await dispatch(listeners.fetch, get('/nunca-visitada.html', 'document'));
    assert.equal((await event.responded).from, 'precache');
  });

  test('the new version deletes the old cache, with the API copies the old worker kept', async () => {
    const { listeners, storage, cacheName } = loadWorker();
    assert.notEqual(cacheName, 'ml-publisher-v2');
    storage.set('ml-publisher-v2', new Map([
      [`${ORIGIN}/api/session`, { status: 200 }],
      [`${ORIGIN}/api/profile`, { status: 200 }]
    ]));
    await dispatch(listeners.activate);
    assert.deepEqual([...storage.keys()], []);
  });
});
