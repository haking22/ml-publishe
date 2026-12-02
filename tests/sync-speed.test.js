const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestPg } = require('./helpers/pg');

// Real PostgreSQL (embedded). The environment must be set before the app modules load.
const PG_PORT = 55000 + Math.floor(Math.random() * 4000);
process.env.DATABASE_URL = `postgresql://postgres:test@localhost:${PG_PORT}/mlpub_test`;
process.env.NODE_ENV = 'test';

const { syncInventory } = require('../src/backend/services/ml-sync');
const { parseListingTotal } = require('../src/browser/listings');

let pg, registry;
const listing = code => ({ code, title: `Anuncio ${code}`, url: `https://casa.mercadolibre.com.do/MRD-${code}-x-_JM` });

describe('sync speed-ups', () => {
  before(async () => {
    pg = await startTestPg({ port: PG_PORT });
    registry = require('../src/backend/registry');
  });
  after(async () => { await pg.stop(); });

  test('the panel total is read in both number formats', () => {
    assert.equal(parseListingTotal('1,732 publicaciones'), 1732);
    assert.equal(parseListingTotal('1.732 publicaciones'), 1732);
    assert.equal(parseListingTotal('Sin datos'), null);
  });

  test('a Plusval id read once is remembered per user', async () => {
    await registry.rememberListingId(3, '764000001', '50001');
    await registry.rememberListingId(3, '764000001', '50002'); // read again: the newest id wins
    assert.equal((await registry.getListingIds(3)).get('764000001'), '50002');
    assert.equal((await registry.getListingIds(4)).size, 0);
  });

  test('a remembered listing is not opened again, a new one is read and remembered', async () => {
    const fetched = [], remembered = [];
    const result = await syncInventory({
      listings: [listing('764000001'), listing('764000002')],
      inventoryRows: [],
      cachedIds: new Map([['764000001', '50002']]),
      rememberId: async (code, id) => { remembered.push([code, id]); },
      fetchDescription: async l => { fetched.push(l.code); return 'Casa en venta ID: 50003'; },
      checkAvailability: async () => ({ available: true }),
      insertIfMissing: async () => false
    });
    assert.deepEqual(fetched, ['764000002']);
    assert.deepEqual(remembered, [['764000002', '50003']]);
    assert.deepEqual(result.por_agregar.map(r => r.id).sort(), ['50002', '50003']);
  });

  test('a cache that cannot be written never stops the sync', async () => {
    const result = await syncInventory({
      listings: [listing('764000009')], inventoryRows: [],
      rememberId: async () => { throw new Error('db caída'); },
      fetchDescription: async () => 'ID: 50009',
      checkAvailability: async () => ({ available: true }),
      insertIfMissing: async () => false
    });
    assert.equal(result.por_agregar.length, 1);
    assert.equal(result.errores.length, 0);
  });

  test('Chrome work waits while another process holds the lock', async () => {
    // Another process (here, another database session) holds the lock.
    const other = await pg.pool.connect();
    await other.query('SELECT pg_advisory_lock(4170311)');
    let ran = false;
    const job = registry.exclusive(async () => { ran = true; return 'hecho'; });
    await new Promise(r => setTimeout(r, 300));
    assert.equal(ran, false, 'must wait for the other process');
    await other.query('SELECT pg_advisory_unlock(4170311)');
    other.release();
    assert.equal(await job, 'hecho');
    assert.equal(ran, true);
  });

  test('the lock is released when the work fails', async () => {
    await assert.rejects(registry.exclusive(async () => { throw new Error('falló'); }), /falló/);
    assert.equal(await registry.exclusive(async () => 'sigue'), 'sigue');
  });
});
