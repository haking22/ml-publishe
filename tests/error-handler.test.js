const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const express = require('express');
const { errorHandler, INTERNAL_MESSAGE } = require('../src/backend/error-handler');
const { createProcessGuards } = require('../src/backend/process-guards');

describe('Error handler', () => {
  let server, base;
  const logged = [];
  const realError = console.error;

  before(async () => {
    const app = express();
    app.use(express.json({ limit: '1kb' }));
    app.post('/echo', (req, res) => res.json(req.body));
    app.get('/user-error', () => { throw new Error('Solo se admiten links de plusval.com.do'); });
    app.get('/async-user-error', async () => { throw new Error('URL inválida'); });
    app.get('/bug', () => { null.property; });
    app.get('/database', () => { throw Object.assign(new Error('connection to server at "10.0.0.5" refused'), { code: 'ECONNREFUSED' }); });
    app.get('/pg', () => { throw Object.assign(new Error('relation "users" does not exist'), { code: '42P01', severity: 'ERROR' }); });
    app.get('/teapot', () => { throw Object.assign(new Error('Soy una tetera'), { status: 418 }); });
    app.get('/upstream', () => { throw Object.assign(new Error('secreto de la API'), { status: 503 }); });
    app.get('/midway', (req, res) => { res.write('inicio\n'); throw new Error('fallo a mitad de respuesta'); });
    app.use(errorHandler);
    console.error = (...args) => { logged.push(args); };
    server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(() => {
    console.error = realError;
    return new Promise(resolve => server.close(resolve));
  });

  const get = async path => { const res = await fetch(base + path); return { status: res.status, body: await res.json() }; };

  test('a message written for the user stays a 400 with that message', async () => {
    assert.deepEqual(await get('/user-error'), { status: 400, body: { error: 'Solo se admiten links de plusval.com.do' } });
    assert.deepEqual(await get('/async-user-error'), { status: 400, body: { error: 'URL inválida' } });
  });

  test('a body over the limit is a 413 in Spanish', async () => {
    const res = await fetch(base + '/echo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ a: 'x'.repeat(2000) }) });
    assert.equal(res.status, 413);
    assert.deepEqual(await res.json(), { error: 'La solicitud es demasiado grande.' });
  });

  test('malformed JSON is a 400 in Spanish', async () => {
    const res = await fetch(base + '/echo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"a":' });
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: 'La solicitud no es un JSON válido.' });
  });

  test('a bug is a 500 with a generic message, and the detail only goes to the console', async () => {
    logged.length = 0;
    const r = await get('/bug');
    assert.deepEqual(r, { status: 500, body: { error: INTERNAL_MESSAGE } });
    assert.equal(logged.length, 1);
    assert.match(String(logged[0][0]), /GET \/bug/);
    assert.ok(logged[0][1] instanceof TypeError);
  });

  test('database and network errors are 500s that never reveal their text', async () => {
    for (const path of ['/database', '/pg']) {
      const r = await get(path);
      assert.equal(r.status, 500, path);
      assert.deepEqual(r.body, { error: INTERNAL_MESSAGE }, path);
    }
  });

  test('a 4xx from a library keeps its status and message; a 5xx hides it', async () => {
    assert.deepEqual(await get('/teapot'), { status: 418, body: { error: 'Soy una tetera' } });
    assert.deepEqual(await get('/upstream'), { status: 503, body: { error: INTERNAL_MESSAGE } });
  });

  test('a failure after the response started does not throw, and the server keeps answering', async () => {
    await fetch(base + '/midway').then(r => r.text()).catch(() => {});
    assert.equal((await get('/user-error')).status, 400);
  });
});

describe('Process guards', () => {
  test('an unhandled rejection is logged and does not exit', () => {
    const logs = [], exits = [];
    const guards = createProcessGuards({ log: (...a) => logs.push(a), exit: code => exits.push(code), exitDelayMs: 1 });
    guards.onUnhandledRejection(new Error('promesa suelta'));
    guards.onUnhandledRejection('texto, no un Error');
    assert.equal(logs.length, 2);
    assert.match(logs[0][0], /Promesa rechazada/);
    assert.ok(logs[1][1] instanceof Error, 'a non-Error reason is wrapped so it has a stack');
    assert.deepEqual(exits, []);
  });

  // Real Node events in a child process: an unhandled rejection would kill it without the guards.
  const run = body => spawnSync(process.execPath, ['-e', `
    const { installProcessGuards } = require(${JSON.stringify(require.resolve('../src/backend/process-guards'))});
    installProcessGuards({ exitDelayMs: 10 });
    ${body}
  `], { encoding: 'utf8', timeout: 10000 });

  test('installed, a real unhandled rejection no longer ends the process', () => {
    const r = run(`Promise.reject(new Error('rechazo real')); setTimeout(() => { console.log('sigo vivo'); }, 100);`);
    assert.equal(r.status, 0);
    assert.match(r.stdout, /sigo vivo/);
    assert.match(r.stderr, /Promesa rechazada sin capturar/);
    assert.match(r.stderr, /rechazo real/);
  });

  test('installed, a real uncaught exception is logged and exits with code 1', () => {
    const r = run(`setTimeout(() => { throw new Error('excepcion real'); }, 10); setTimeout(() => {}, 5000);`);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Excepción sin capturar/);
    assert.match(r.stderr, /excepcion real/);
  });

  test('an uncaught exception is logged and then exits with code 1', async () => {
    const logs = [], exits = [];
    const guards = createProcessGuards({ log: (...a) => logs.push(a), exit: code => exits.push(code), exitDelayMs: 10 });
    guards.onUncaughtException(new Error('se rompió'));
    assert.equal(logs.length, 1);
    assert.deepEqual(exits, [], 'it waits a moment so the log is written');
    await new Promise(resolve => setTimeout(resolve, 60));
    assert.deepEqual(exits, [1]);
  });
});
