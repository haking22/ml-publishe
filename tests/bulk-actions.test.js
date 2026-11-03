const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');

// "Pausar todas" and "Eliminar todas" run in server.js as background jobs, so these tests run it for real and stub only
// what touches Chrome, Plusval and the database.
const stub = (rel, exports) => {
  const file = require.resolve(path.join('..', 'src', rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};

const state = {};
let queue = Promise.resolve();
const exclusive = fn => {
  const run = queue.then(() => fn());
  queue = run.catch(() => {});
  return run;
};

let server, base;

before(async () => {
  stub('browser/chrome', { portFor: () => 9333, isLoggedIn: async () => state.loggedIn, isRunning: async () => true, openChrome: async () => {}, clearMercadoLibreCookies: async () => {} });
  stub('browser/publisher', { publishProperty: async () => ({}), downloadPhotos: async () => [] });
  stub('backend/services/scraper', { scrapeProperty: async () => ({}), extractPropertyId: s => s, listPropertyIds: async () => [] });
  stub('backend/services/availability', { checkAvailability: async id => ({ id, available: state.stillOnPlusval.has(String(id)) }) });
  stub('browser/listings', {
    pauseListing: async code => {
      state.pausing.push(code);
      await new Promise(r => setTimeout(r, state.deleteMs));
      return state.failCodes.has(code) ? { ok: false, message: 'Mercado Libre no respondió' } : { ok: true };
    },
    deleteListing: async code => {
      state.deleting.push(code);
      await new Promise(r => setTimeout(r, state.deleteMs));
      if (state.goneCodes.has(code)) return { ok: true, alreadyGone: true, message: 'ya estaba eliminado' };
      return state.failCodes.has(code) ? { ok: false, message: 'Mercado Libre no respondió' } : { ok: true };
    },
    mlCodeFromUrl: url => (String(url).match(/MRD-(\d+)/) || [])[1] || null
  });
  stub('browser/crm', { isCrmListUrl: () => false, listCrmPropertyIds: async () => [] });
  stub('backend/registry', {
    exclusive,
    getUserInventory: async () => state.rows.filter(r => !r.deleted_at),
    getItem: async (user, id) => state.rows.find(r => r.property_id === String(id) && !r.deleted_at) || null,
    markValidation: async () => {},
    markPaused: async (user, id) => { state.rows.find(r => r.property_id === String(id)).paused_at = new Date(); },
    markClosed: async (user, id) => {
      const row = state.rows.find(r => r.property_id === String(id));
      row.ml_closed_at = row.deleted_at = new Date();
    },
    isPublishedByUser: async () => false,
    markPublished: async () => {},
    getDueForValidation: async () => []
  });
  stub('backend/publish-errors', { recordError: async () => {}, resolveErrors: async () => {} });
  stub('backend/auth', { currentUser: req => req.headers['x-test-user'] || '1', getUserProfile: async () => ({}) });
  // Every test user has accepted the legal documents, which the API requires before anything else.
  const accepted = { version: '1.0', acceptedAt: new Date().toISOString() };
  const legalFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mlp-legal-')), 'legal.json');
  fs.writeFileSync(legalFile, JSON.stringify({ users: Object.fromEntries(['u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7', 'p1', 'p2', 'p3', 'u8'].map(u => [u, accepted])) }));
  process.env.LEGAL_ACCEPTANCE_FILE = legalFile;
  process.env.BULK_LOG_FILE = path.join(path.dirname(legalFile), 'acciones-en-lote.jsonl');

  const { app } = require('../src/backend/server');
  server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise(resolve => server.close(resolve)));

const row = (id, { status = 'unavailable', paused = true } = {}) => ({
  property_id: String(id), title: `Propiedad ${id}`, ml_url: `https://ml.example/MRD-${id}000-x`,
  plusval_status: status, paused_at: paused ? new Date() : null, ml_closed_at: null, deleted_at: null
});

beforeEach(() => {
  state.loggedIn = true;
  state.stillOnPlusval = new Set();
  state.failCodes = new Set();
  state.goneCodes = new Set();
  state.deleting = [];
  state.pausing = [];
  state.deleteMs = 1;
});

const post = (url, user) => fetch(`${base}${url}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-test-user': user }, body: '{}' });
const status = async (user, route = 'delete-all') => (await (await fetch(`${base}/api/listings/${route}`, { headers: { 'x-test-user': user } })).json()).job;
async function untilFinished(user, route = 'delete-all') {
  for (let i = 0; i < 200; i++) {
    const job = await status(user, route);
    if (job && !job.running) return job;
    await new Promise(r => setTimeout(r, 10));
  }
  throw new Error('the job did not finish');
}

describe('Eliminar todas', () => {
  test('answers at once and deletes every paused listing no longer on Plusval in the background', async () => {
    state.rows = [row(101), row(102), row(103, { paused: false }), row(104, { status: 'available', paused: false })];
    state.deleteMs = 30;
    const res = await post('/api/listings/delete-all', 'u1');
    assert.equal(res.status, 202);
    const started = (await res.json()).job;
    assert.equal(started.running, true);
    assert.equal(started.total, 2);
    assert.equal(started.done, 0, 'the request returns before the first deletion ends');

    const job = await untilFinished('u1');
    assert.deepEqual({ succeeded: job.succeeded, done: job.done, failed: job.failed }, { succeeded: 2, done: 2, failed: [] });
    assert.deepEqual(state.deleting, ['101000', '102000']);
    assert.deepEqual(state.rows.filter(r => r.deleted_at).map(r => r.property_id), ['101', '102']);
    // Each step is written down, so a run cut short by a restart can still be explained.
    const log = fs.readFileSync(process.env.BULK_LOG_FILE, 'utf8').trim().split('\n').map(JSON.parse).filter(l => l.user === 'u1' && l.action === 'delete');
    assert.deepEqual(log.map(l => l.event), ['inicio', 'item', 'item', 'fin']);
    assert.deepEqual(log.filter(l => l.event === 'item').map(l => [l.id, l.outcome]), [['101', 'eliminado'], ['102', 'eliminado']]);
  });

  test('a listing back on Plusval is not deleted and is reported', async () => {
    state.rows = [row(201), row(202)];
    state.stillOnPlusval.add('202');
    await post('/api/listings/delete-all', 'u2');
    const job = await untilFinished('u2');
    assert.equal(job.succeeded, 1);
    assert.deepEqual(state.deleting, ['201000']);
    assert.equal(job.failed[0].id, '202');
    assert.match(job.failed[0].error, /sigue disponible/);
  });

  test('a second start while one runs is refused', async () => {
    state.rows = [row(301), row(302)];
    state.deleteMs = 60;
    assert.equal((await post('/api/listings/delete-all', 'u3')).status, 202);
    assert.equal((await post('/api/listings/delete-all', 'u3')).status, 409);
    await untilFinished('u3');
  });

  test('Detener ends the job after the listing in progress', async () => {
    state.rows = [row(401), row(402), row(403)];
    state.deleteMs = 60;
    await post('/api/listings/delete-all', 'u4');
    await new Promise(r => setTimeout(r, 20));
    await post('/api/listings/delete-all/stop', 'u4');
    const job = await untilFinished('u4');
    assert.equal(job.stopped, true);
    assert.equal(job.succeeded, 1);
    assert.deepEqual(state.deleting, ['401000']);
  });

  test('stops after five Mercado Libre failures in a row', async () => {
    state.rows = [601, 602, 603, 604, 605, 606].map(id => row(id));
    for (const id of [601, 602, 603, 604, 605, 606]) state.failCodes.add(`${id}000`);
    await post('/api/listings/delete-all', 'u6');
    const job = await untilFinished('u6');
    assert.equal(job.done, 5);
    assert.equal(job.succeeded, 0);
    assert.match(job.halted, /5 fallos seguidos/);
  });

  test('a listing Mercado Libre no longer has counts as done, is closed in the inventory and never halts the job', async () => {
    state.rows = [row(901), row(902), row(903), row(904), row(905), row(906), row(907)];
    for (const id of [901, 902, 903, 904, 905, 906]) state.goneCodes.add(`${id}000`);
    await post('/api/listings/delete-all', 'u8');
    const job = await untilFinished('u8');
    assert.equal(job.halted, null, 'six "already gone" in a row is not a Mercado Libre failure');
    assert.deepEqual({ succeeded: job.succeeded, failed: job.failed.length, done: job.done }, { succeeded: 7, failed: 0, done: 7 });
    assert.equal(state.rows.filter(r => r.ml_closed_at).length, 7, 'all of them leave the inventory');
    const log = fs.readFileSync(process.env.BULK_LOG_FILE, 'utf8').trim().split('\n').map(JSON.parse).filter(l => l.user === 'u8' && l.event === 'item');
    assert.deepEqual(log.map(l => l.outcome), ['ya cerrado', 'ya cerrado', 'ya cerrado', 'ya cerrado', 'ya cerrado', 'ya cerrado', 'eliminado']);
  });

  test('with nothing to delete it says so and starts nothing', async () => {
    state.rows = [row(501, { paused: false })];
    const res = await post('/api/listings/delete-all', 'u5');
    assert.equal(res.status, 400);
    assert.equal(await status('u5'), null);
  });

  test('without a Mercado Libre session nothing starts', async () => {
    state.rows = [row(701)];
    state.loggedIn = false;
    const res = await post('/api/listings/delete-all', 'u7');
    assert.notEqual(res.status, 202);
    assert.equal(await status('u7'), null);
    assert.deepEqual(state.deleting, []);
  });
});

describe('Pausar todas', () => {
  test('pauses every active listing no longer on Plusval in the background, and leaves the rest alone', async () => {
    state.rows = [row(801, { paused: false }), row(802, { paused: false }), row(803), row(804, { status: 'available', paused: false })];
    state.deleteMs = 30;
    const res = await post('/api/listings/pause-all', 'p1');
    assert.equal(res.status, 202);
    const started = (await res.json()).job;
    assert.equal(started.total, 2);
    assert.equal(started.done, 0, 'the request returns before the first pause ends');
    const job = await untilFinished('p1', 'pause-all');
    assert.equal(job.succeeded, 2);
    assert.deepEqual(state.pausing, ['801000', '802000']);
    assert.deepEqual(state.deleting, [], 'pausing never deletes');
    assert.ok(state.rows.filter(r => ['801', '802'].includes(r.property_id)).every(r => r.paused_at));
  });

  test('a listing back on Plusval is not paused and is reported', async () => {
    state.rows = [row(811, { paused: false }), row(812, { paused: false })];
    state.stillOnPlusval.add('812');
    await post('/api/listings/pause-all', 'p2');
    const job = await untilFinished('p2', 'pause-all');
    assert.equal(job.succeeded, 1);
    assert.deepEqual(state.pausing, ['811000']);
    assert.match(job.failed[0].error, /sigue disponible/);
  });

  test('pausing and deleting are separate jobs with their own progress', async () => {
    state.rows = [row(821, { paused: false }), row(822)];
    state.deleteMs = 40;
    assert.equal((await post('/api/listings/pause-all', 'p3')).status, 202);
    assert.equal((await post('/api/listings/delete-all', 'p3')).status, 202);
    const paused = await untilFinished('p3', 'pause-all');
    const deleted = await untilFinished('p3', 'delete-all');
    assert.deepEqual([paused.action, paused.succeeded, deleted.action, deleted.succeeded], ['pause', 1, 'delete', 1]);
  });
});
