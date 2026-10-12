const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestPg } = require('./helpers/pg');

// Real PostgreSQL (embedded). The environment must be set before the app modules load.
const PG_PORT = 55000 + Math.floor(Math.random() * 4000);
process.env.DATABASE_URL = `postgresql://postgres:test@localhost:${PG_PORT}/mlpub_test`;
process.env.NODE_ENV = 'test';

let pg, registry;
const row = (id, extra = {}) => ({
  property_id: id, title: `Casa ${id}`, source_url: `https://plusval.com.do/propiedad/${id}`,
  ml_url: `https://casa.mercadolibre.com.do/MRD-76000${id}-x-_JM`, ml_item_id: `76000${id}`, ...extra
});

describe('inventory insert-only for the sync', () => {
  before(async () => {
    pg = await startTestPg({ port: PG_PORT });
    registry = require('../src/backend/registry');
    await pg.pool.query("INSERT INTO users (id, username, password_hash) VALUES (1, 'u1', 'x'), (2, 'u2', 'x')");
  });
  after(async () => { await pg.stop(); });

  test('adds a new row', async () => {
    assert.equal(await registry.insertIfMissing(1, row('100001')), true);
    const rows = await registry.getInventoryForSync(1);
    assert.equal(rows.length, 1);
  });

  test('an existing row is left exactly as it was', async () => {
    await registry.insertIfMissing(1, row('100002', { title: 'Original' }));
    const added = await registry.insertIfMissing(1, row('100002', { title: 'CAMBIADO', ml_url: 'https://otro/MRD-999999999' }));
    assert.equal(added, false);
    const r = (await registry.getInventoryForSync(1)).find(x => x.property_id === '100002');
    assert.equal(r.ml_url.includes('MRD-99999'), false);
    const title = (await pg.pool.query("SELECT title FROM inventory WHERE user_id=1 AND property_id='100002'")).rows[0].title;
    assert.equal(title, 'Original');
  });

  test('a row removed from the inventory is not brought back or changed', async () => {
    await registry.insertIfMissing(1, row('100003'));
    await pg.pool.query("UPDATE inventory SET deleted_at = NOW() WHERE user_id=1 AND property_id='100003'");
    const added = await registry.insertIfMissing(1, row('100003', { title: 'Otra vez' }));
    assert.equal(added, false);
    const r = (await pg.pool.query("SELECT title, deleted_at FROM inventory WHERE user_id=1 AND property_id='100003'")).rows[0];
    assert.notEqual(r.deleted_at, null);
    assert.notEqual(r.title, 'Otra vez');
  });

  test('getInventoryForSync includes removed rows and only the user\'s own', async () => {
    await registry.insertIfMissing(2, row('200001'));
    const mine = await registry.getInventoryForSync(1);
    assert.ok(mine.some(r => r.property_id === '100003' && r.deleted_at));
    assert.ok(!mine.some(r => r.property_id === '200001'));
  });
});
