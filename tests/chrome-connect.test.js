const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

// A "Chrome" that answers its HTTP endpoints but never opens the DevTools connection, like the one that hung a batch.
let server, port;
before(async () => {
  process.env.CHROME_CONNECT_TIMEOUT_MS = '500';
  server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url.startsWith('/json/version')) return res.end(JSON.stringify({ webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/browser/hung` }));
    if (req.url.startsWith('/json/list')) return res.end(JSON.stringify([{ type: 'page' }]));
    res.end('{}');
  });
  // The WebSocket upgrade is accepted by nobody: the socket stays open and silent.
  server.on('upgrade', () => {});
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
});

after(() => {
  server.closeAllConnections?.();
  return new Promise(resolve => server.close(resolve));
});

test('a Chrome that answers HTTP but never connects is reported as hung, quickly and in plain words', async () => {
  const { connect } = require('../src/browser/chrome');
  const started = Date.now();
  await assert.rejects(connect(port), err => {
    assert.equal(err.chromeUnresponsive, true);
    assert.match(err.message, /Chrome no responde/);
    return true;
  });
  assert.ok(Date.now() - started < 5000, 'it does not wait the 30 s default');
});

test('a Chrome that misses one try and answers the next connects without an error', async () => {
  const { chromium } = require('playwright');
  const { connect } = require('../src/browser/chrome');
  const context = {};
  const original = chromium.connectOverCDP;
  let tries = 0;
  chromium.connectOverCDP = async () => {
    tries++;
    if (tries === 1) throw Object.assign(new Error('Timeout'), { name: 'TimeoutError' });
    return { contexts: () => [context] };
  };
  try {
    const connected = await connect(port);
    assert.equal(connected.context, context);
    assert.equal(tries, 2);
  } finally {
    chromium.connectOverCDP = original;
  }
});
