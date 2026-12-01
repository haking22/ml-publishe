const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');

// "Reactivar" (one listing) and "Reactivar todas" (background job) run in server.js for real; only what touches Chrome,
// Plusval and the database is stubbed.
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
      if (state.unconfirmedCodes.has(code)) return { ok: true, unconfirmed: true, seen: 'active', message: 'aún lo muestra como "active"' };
      return state.failCodes.has(code) ? { ok: false, message: 'Mercado Libre no respondió' } : { ok: true };
    },
    openListingSession: async () => ({ page: {}, close: async () => { state.sessionClosed = true; } }),
    readPausedListings: async () => { state.readPaused++; return { listings: state.mlPaused.map(code => ({ code, title: `t${code}`, url: `https://ml.example/MRD-${code}` })) }; },
    reactivateListing: async code => {
      state.reactivating.push(code);
      await new Promise(r => setTimeout(r, state.deleteMs));
      if (state.goneCodes.has(code)) return { ok: false, message: `No encontré el anuncio ${code} en Mercado Libre. Puede que ya esté cerrado.` };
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
    markPaused: async (user, id) => { state.rows.find(r => r.property_id === String(id)).paused_at = new Date(); },
    markValidation: async (user, id, st) => { state.rows.find(r => r.property_id === String(id)).plusval_status = st; },
    markReactivated: async (user, id) => { state.rows.find(r => r.property_id === String(id)).paused_at = null; },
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
  fs.writeFileSync(legalFile, JSON.stringify({ users: Object.fromEntries(['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8', 's1', 's2', 's3', 's4', 's5'].map(u => [u, accepted])) }));
  process.env.LEGAL_ACCEPTANCE_FILE = legalFile;
  process.env.BULK_LOG_FILE = path.join(path.dirname(legalFile), 'acciones-en-lote.jsonl');

  const { app } = require('../src/backend/server');
  server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise(resolve => server.close(resolve)));

const row = (id, { status = 'available', paused = true } = {}) => ({
  property_id: String(id), title: `Propiedad ${id}`, ml_url: `https://ml.example/MRD-${id}000-x`,
  plusval_status: status, paused_at: paused ? new Date() : null, ml_closed_at: null, deleted_at: null
});

beforeEach(() => {
  state.loggedIn = true;
  state.stillOnPlusval = new Set();
  state.failCodes = new Set();
  state.goneCodes = new Set();
  state.unconfirmedCodes = new Set();
  state.deleting = [];
  state.pausing = [];
  state.reactivating = [];
  state.mlPaused = [];
  state.readPaused = 0;
  state.sessionClosed = false;
  state.deleteMs = 1;
});

const post = (url, user, body = {}) => fetch(`${base}${url}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-test-user': user }, body: JSON.stringify(body) });
const status = async (user, route = 'reactivate-all') => (await (await fetch(`${base}/api/listings/${route}`, { headers: { 'x-test-user': user } })).json()).job;
async function untilFinished(user, route = 'reactivate-all') {
  for (let i = 0; i < 200; i++) {
    const job = await status(user, route);
    if (job && !job.running) return job;
    await new Promise(r => setTimeout(r, 10));
  }
  throw new Error('the job did not finish');
}


describe('Reactivar (un anuncio)', () => {
  test('reactivates a paused listing that is back on Plusval and marks the row as active', async () => {
    state.rows = [row(1101)];
    state.stillOnPlusval.add('1101');
    const res = await post('/api/listings/reactivate', 's1', { propertyId: '1101' });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).ok, true);
    assert.deepEqual(state.reactivating, ['1101000']);
    assert.equal(state.rows[0].paused_at, null, 'the row is no longer paused');
  });

  test('a property no longer on Plusval is not reactivated', async () => {
    state.rows = [row(1201)];
    const res = await post('/api/listings/reactivate', 's2', { propertyId: '1201' });
    assert.equal(res.status, 409);
    assert.match((await res.json()).error, /ya no está disponible en Plusval/);
    assert.deepEqual(state.reactivating, []);
    assert.ok(state.rows[0].paused_at, 'the row stays paused');
  });

  test('a listing that is not paused is refused', async () => {
    state.rows = [row(1301, { paused: false })];
    state.stillOnPlusval.add('1301');
    const res = await post('/api/listings/reactivate', 's3', { propertyId: '1301' });
    assert.equal(res.status, 409);
    assert.match((await res.json()).error, /no está pausado/);
    assert.deepEqual(state.reactivating, []);
  });

  test('a listing Mercado Libre no longer shows is reported like a failed pause, and the row stays paused', async () => {
    state.rows = [row(1401)];
    state.stillOnPlusval.add('1401');
    state.goneCodes.add('1401000');
    const res = await post('/api/listings/reactivate', 's4', { propertyId: '1401' });
    assert.equal(res.status, 502);
    assert.match((await res.json()).message, /No encontré el anuncio/);
    assert.ok(state.rows[0].paused_at);
    assert.equal(state.rows[0].ml_closed_at, null, 'reactivating never closes a row');
  });

  test('without a Mercado Libre session nothing is touched', async () => {
    state.rows = [row(1501)];
    state.stillOnPlusval.add('1501');
    state.loggedIn = false;
    const res = await post('/api/listings/reactivate', 's5', { propertyId: '1501' });
    assert.notEqual(res.status, 200);
    assert.deepEqual(state.reactivating, []);
  });
});

describe('Reactivar todas', () => {
  test('answers at once and reactivates, in the background, every paused listing back on Plusval', async () => {
    // 2101 and 2102 qualify; 2103 is active, 2104 is paused but Plusval says it is gone, 2105 was never validated.
    state.rows = [row(2101), row(2102), row(2103, { paused: false }), row(2104, { status: 'unavailable' }), row(2105, { status: 'unknown' })];
    for (const id of ['2101', '2102']) state.stillOnPlusval.add(id);
    state.deleteMs = 30;
    const res = await post('/api/listings/reactivate-all', 'r1');
    assert.equal(res.status, 202);
    const started = (await res.json()).job;
    assert.equal(started.action, 'reactivate');
    assert.equal(started.total, 2);
    assert.equal(started.done, 0, 'the request returns before the first reactivation ends');

    const job = await untilFinished('r1');
    assert.deepEqual({ succeeded: job.succeeded, done: job.done, failed: job.failed }, { succeeded: 2, done: 2, failed: [] });
    assert.deepEqual(state.reactivating, ['2101000', '2102000']);
    assert.deepEqual(state.rows.filter(r => r.paused_at).map(r => r.property_id), ['2104', '2105']);
    const log = fs.readFileSync(process.env.BULK_LOG_FILE, 'utf8').trim().split('\n').map(JSON.parse).filter(l => l.user === 'r1' && l.action === 'reactivate');
    assert.deepEqual(log.map(l => l.event), ['inicio', 'item', 'item', 'fin']);
    assert.deepEqual(log.filter(l => l.event === 'item').map(l => [l.id, l.outcome]), [['2101', 'reactivado'], ['2102', 'reactivado']]);
  });

  test('a listing that left Plusval since the last validation is skipped and reported', async () => {
    state.rows = [row(2201), row(2202)];
    state.stillOnPlusval.add('2201');
    await post('/api/listings/reactivate-all', 'r2');
    const job = await untilFinished('r2');
    assert.equal(job.succeeded, 1);
    assert.deepEqual(state.reactivating, ['2201000']);
    assert.equal(job.failed[0].id, '2202');
    assert.match(job.failed[0].error, /ya no está disponible en Plusval/);
    assert.ok(state.rows.find(r => r.property_id === '2202').paused_at, 'the skipped one stays paused');
  });

  test('a second start while one runs answers 409 with the running job', async () => {
    state.rows = [row(2301), row(2302)];
    for (const id of ['2301', '2302']) state.stillOnPlusval.add(id);
    state.deleteMs = 60;
    assert.equal((await post('/api/listings/reactivate-all', 'r3')).status, 202);
    const second = await post('/api/listings/reactivate-all', 'r3');
    assert.equal(second.status, 409);
    const data = await second.json();
    assert.match(data.error, /Ya se están reactivando/);
    assert.equal(data.job.running, true, 'the page can follow the job already running');
    await untilFinished('r3');
  });

  test('Detener ends the job after the listing in progress', async () => {
    state.rows = [row(2401), row(2402), row(2403)];
    for (const id of ['2401', '2402', '2403']) state.stillOnPlusval.add(id);
    state.deleteMs = 60;
    await post('/api/listings/reactivate-all', 'r4');
    await new Promise(r => setTimeout(r, 20));
    await post('/api/listings/reactivate-all/stop', 'r4');
    const job = await untilFinished('r4');
    assert.equal(job.stopped, true);
    assert.equal(job.succeeded, 1);
    assert.deepEqual(state.reactivating, ['2401000']);
  });

  test('listings Mercado Libre no longer shows count as failures, stay paused, and five in a row halt the job', async () => {
    const ids = [2601, 2602, 2603, 2604, 2605, 2606];
    state.rows = ids.map(id => row(id));
    for (const id of ids) { state.stillOnPlusval.add(String(id)); state.goneCodes.add(`${id}000`); }
    await post('/api/listings/reactivate-all', 'r6');
    const job = await untilFinished('r6');
    assert.equal(job.done, 5);
    assert.equal(job.succeeded, 0);
    assert.match(job.halted, /5 fallos seguidos/);
    assert.ok(state.rows.every(r => r.paused_at && !r.ml_closed_at));
  });

  test('a pause Mercado Libre took but does not show yet counts as done, never as a failure, and does not halt the job', async () => {
    const ids = [2701, 2702, 2703, 2704, 2705, 2706];
    state.rows = ids.map(id => row(id, { paused: false, status: 'unavailable' }));
    for (const id of ids) state.unconfirmedCodes.add(`${id}000`);
    await post('/api/listings/pause-all', 'r7');
    const job = await untilFinished('r7', 'pause-all');
    assert.equal(job.done, 6);
    assert.equal(job.succeeded, 6);
    assert.deepEqual(job.failed, []);
    assert.equal(job.halted, null);
    assert.ok(state.rows.every(r => r.paused_at));
  });

  test('with nothing to reactivate it says so and starts nothing', async () => {
    state.rows = [row(2501, { paused: false }), row(2502, { status: 'unavailable' })];
    const res = await post('/api/listings/reactivate-all', 'r5');
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /No hay anuncios pausados/);
    assert.equal(await status('r5'), null);
  });

  test('reactivating and pausing are separate jobs with their own progress', async () => {
    state.rows = [row(2701), row(2702, { status: 'unavailable', paused: false })];
    state.stillOnPlusval.add('2701');
    state.deleteMs = 40;
    assert.equal((await post('/api/listings/reactivate-all', 'r7')).status, 202);
    assert.equal((await post('/api/listings/pause-all', 'r7')).status, 202);
    const reactivated = await untilFinished('r7');
    const paused = await untilFinished('r7', 'pause-all');
    assert.deepEqual([reactivated.action, reactivated.succeeded, paused.action, paused.succeeded], ['reactivate', 1, 'pause', 1]);
  });
});

describe('Cargar pausadas y comparar con Plusval', () => {
  const sync = async user => {
    const res = await post('/api/inventory/sync-paused', user);
    const events = (await res.text()).trim().split('\n').filter(Boolean).map(JSON.parse);
    return { status: res.status, events, result: events.find(e => e.type === 'done')?.result };
  };

  test('reads the paused list first, marks the rows paused there, and says which are back on Plusval', async () => {
    // 3001 is paused on Mercado Libre but the table has it as active; 3002 is no longer on Plusval; 3003 is not in the
    // inventory; 3004 is paused in the table but Mercado Libre does not list it as paused.
    state.rows = [row(3001, { paused: false, status: 'unknown' }), row(3002, { status: 'unknown' }), row(3004, { status: 'unknown' })];
    state.mlPaused = ['3001000', '3002000', '3003000'];
    state.stillOnPlusval.add('3001');
    const { status: code, events, result } = await sync('s1');
    assert.equal(code, 200);
    assert.equal(state.readPaused, 1);
    assert.ok(events.findIndex(e => e.phase === 'leyendo') < events.findIndex(e => e.phase === 'comparando'), 'Mercado Libre is read before comparing');
    assert.deepEqual({ leidas: result.leidas, en_inventario: result.en_inventario, fuera: result.fuera_del_inventario }, { leidas: 3, en_inventario: 2, fuera: 1 });
    assert.deepEqual(result.reactivables.map(r => r.id), ['3001']);
    assert.equal(result.siguen_sin_plusval, 1);
    assert.equal(result.marcadas, 1);
    const byId = id => state.rows.find(r => r.property_id === id);
    assert.ok(byId('3001').paused_at, 'now recorded as paused');
    assert.equal(byId('3001').plusval_status, 'available');
    assert.equal(byId('3002').plusval_status, 'unavailable');
    assert.equal(byId('3004').plusval_status, 'unknown', 'a row Mercado Libre did not list as paused is not compared');
    assert.equal(state.sessionClosed, true);
  });

  test('what it finds is exactly what "Reactivar todas" then offers', async () => {
    state.rows = [row(3101, { paused: false, status: 'unknown' }), row(3102, { paused: false, status: 'unknown' })];
    state.mlPaused = ['3101000', '3102000'];
    state.stillOnPlusval.add('3101');
    await sync('s2');
    const res = await post('/api/listings/reactivate-all', 's2');
    assert.equal(res.status, 202);
    assert.equal((await res.json()).job.total, 1);
    await untilFinished('s2');
    assert.deepEqual(state.reactivating, ['3101000']);
  });

  test('without a Mercado Libre session nothing is read', async () => {
    state.rows = [row(3201)];
    state.loggedIn = false;
    const res = await post('/api/inventory/sync-paused', 's3');
    assert.notEqual(res.status, 200);
    assert.equal(state.readPaused, 0);
  });
});
