const { test, describe, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const http = require('node:http');

const CHROME_MODULE = require.resolve('../src/browser/chrome');
const DEFAULT_CAP = 100 * 1024 * 1024;
const NO_ENV = { CHROME_CACHE_MB: undefined, CHROME_FLAGS: undefined, CHROME_ENABLE_EXTENSIONS: undefined };

// chrome.js reads its settings from the environment when it loads, and takes `spawn` once, at that moment,
// so every case loads a fresh copy: after setting the environment and after any spawn stub is in place.
function loadChrome(env = {}) {
  const before = {};
  for (const [name, value] of Object.entries(env)) {
    before[name] = process.env[name];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  delete require.cache[CHROME_MODULE];
  try {
    return require(CHROME_MODULE);
  } finally {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    delete require.cache[CHROME_MODULE];
  }
}

// Replaces spawn with a stub that records every launch instead of starting a Chrome.
function stubSpawn(onLaunch = () => {}) {
  const launches = [];
  mock.method(childProcess, 'spawn', (command, args, options) => {
    launches.push({ command, args, options });
    onLaunch(args);
    return { unref() {} };
  });
  return launches;
}

describe('flags Chrome is started with', () => {
  test('caps the disk cache at 100 MB by default', () => {
    const { launchArgs } = loadChrome(NO_ENV);
    assert.ok(launchArgs(9402, '/tmp/profile', 'https://example.test/').includes(`--disk-cache-size=${DEFAULT_CAP}`));
  });

  test('CHROME_CACHE_MB changes the cap', () => {
    const { launchArgs } = loadChrome({ ...NO_ENV, CHROME_CACHE_MB: '20' });
    assert.ok(launchArgs(9402, '/tmp/profile', 'https://example.test/').includes(`--disk-cache-size=${20 * 1024 * 1024}`));
  });

  test('a CHROME_CACHE_MB that is not a positive number falls back to the default', () => {
    for (const value of ['abc', '0', '']) {
      const { launchArgs } = loadChrome({ ...NO_ENV, CHROME_CACHE_MB: value });
      assert.ok(launchArgs(9402, '/tmp/profile', 'https://example.test/').includes(`--disk-cache-size=${DEFAULT_CAP}`), `value "${value}"`);
    }
  });

  test('keeps the port, the profile and the URL, and puts CHROME_FLAGS after the defaults', () => {
    const { launchArgs } = loadChrome({ ...NO_ENV, CHROME_FLAGS: '--no-sandbox --disable-gpu' });
    const args = launchArgs(9402, '/tmp/profile', 'https://example.test/');
    assert.equal(args[0], '--remote-debugging-port=9402');
    assert.equal(args[1], '--user-data-dir=/tmp/profile');
    assert.equal(args.at(-1), 'https://example.test/');
    assert.deepEqual(args.slice(-3, -1), ['--no-sandbox', '--disable-gpu']);
    assert.ok(args.indexOf(`--disk-cache-size=${DEFAULT_CAP}`) < args.indexOf('--no-sandbox'));
  });

  test('turns off the background work the app never uses', () => {
    const { launchArgs } = loadChrome(NO_ENV);
    const args = launchArgs(9402, '/tmp/profile', 'https://example.test/');
    for (const flag of ['--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-default-apps']) {
      assert.ok(args.includes(flag), flag);
    }
    const lists = args.filter(arg => arg.startsWith('--disable-features='));
    assert.equal(lists.length, 1);
    assert.deepEqual(lists[0].slice('--disable-features='.length).split(','), ['Translate', 'MediaRouter', 'OptimizationHints', 'Glic']);
  });

  test("a --disable-features in CHROME_FLAGS is merged into the app's list, because Chrome keeps only the last one", () => {
    const { launchArgs } = loadChrome({ ...NO_ENV, CHROME_FLAGS: '--disable-features=Foo,Translate --no-sandbox' });
    const args = launchArgs(9402, '/tmp/profile', 'https://example.test/');
    const lists = args.filter(arg => arg.startsWith('--disable-features='));
    assert.equal(lists.length, 1);
    assert.deepEqual(lists[0].slice('--disable-features='.length).split(',').sort(), ['Foo', 'Glic', 'MediaRouter', 'OptimizationHints', 'Translate']);
    assert.ok(args.includes('--no-sandbox'));
  });

  test('never uses flags that would break the saved sessions or raise the consumption', () => {
    // A mock keychain or a basic password store leave Chrome unable to read the cookies it already saved;
    // --enable-automation changes how Chrome shows up to Google sign-in; the other two keep idle tabs busy.
    const { launchArgs } = loadChrome(NO_ENV);
    const args = launchArgs(9402, '/tmp/profile', 'https://example.test/');
    for (const flag of ['--use-mock-keychain', '--password-store=basic', '--enable-automation', '--disable-renderer-backgrounding', '--disable-background-timer-throttling']) {
      assert.equal(args.includes(flag), false, flag);
    }
  });

  test('extensions are not loaded unless CHROME_ENABLE_EXTENSIONS asks for them', () => {
    const url = 'https://example.test/';
    const disabled = env => loadChrome({ ...NO_ENV, ...env }).launchArgs(9402, '/tmp/profile', url).includes('--disable-extensions');
    assert.equal(disabled({}), true);
    assert.equal(disabled({ CHROME_ENABLE_EXTENSIONS: '0' }), true);
    assert.equal(disabled({ CHROME_ENABLE_EXTENSIONS: '1' }), false);
    assert.equal(disabled({ CHROME_ENABLE_EXTENSIONS: 'true' }), false);
  });
});

describe('Chrome opened for a user', () => {
  afterEach(() => mock.restoreAll());

  test('openChrome, with the profile of the user it opens Chrome for', async () => {
    const userId = 91; // port 9491, never a real user's Chrome
    let fakeChrome;
    // The stub stands in for Chrome starting up: once it is "launched", the port answers.
    const launches = stubSpawn(() => {
      fakeChrome = http.createServer((req, res) => res.end('{}')).listen(9400 + userId, '127.0.0.1');
    });
    const { openChrome, profileFor } = loadChrome(NO_ENV);
    try {
      assert.deepEqual(await openChrome(userId, 'https://example.test/'), { alreadyOpen: false });
    } finally {
      fakeChrome?.closeAllConnections();
      fakeChrome?.close();
    }
    assert.equal(launches.length, 1);
    assert.ok(launches[0].args.includes(`--disk-cache-size=${DEFAULT_CAP}`));
    assert.ok(launches[0].args.includes(`--user-data-dir=${profileFor(userId)}`));
  });
});
