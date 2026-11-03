const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestPg } = require('./helpers/pg');

// Real PostgreSQL (embedded). The environment must be set before the app modules load.
const PG_PORT = 55000 + Math.floor(Math.random() * 4000);
process.env.DATABASE_URL = `postgresql://postgres:test@localhost:${PG_PORT}/mlpub_test`;
process.env.NODE_ENV = 'test';

let pg, errors;

describe('pending publish errors and how they were solved', () => {
  before(async () => {
    pg = await startTestPg({ port: PG_PORT });
    errors = require('../src/backend/publish-errors');
    await pg.pool.query("INSERT INTO users (id, username, password_hash) VALUES (1, 'u1', 'x'), (2, 'u2', 'x')");
  });
  after(async () => { await pg.stop(); });

  test('a failure keeps where its form stopped, and the pending list shows the latest one per property', async () => {
    const choice = { field: 'dirección', wanted: 'Av. España', options: ['Av. España, Santo Domingo Este'] };
    await errors.recordError(1, 'b1', '500', 'Categoría', 'primero', { form: 'f1', title: 'Casa 500' });
    await errors.recordError(1, 'b2', '500', 'Ubicación', 'ninguna coincide', { task: 'location_task', form: 'f2', choice, title: 'Casa 500' });
    await errors.recordError(2, 'b3', '600', 'Fotos', 'de otro usuario', {});
    const pending = await errors.listPendingErrors(1);
    assert.equal(pending.length, 1);
    assert.equal(pending[0].propertyId, '500');
    assert.equal(pending[0].title, 'Casa 500');
    assert.equal(pending[0].message, 'ninguna coincide');
    assert.deepEqual(pending[0].resume, { stage: 'Ubicación', task: 'location_task', form: 'f2' });
    assert.deepEqual(pending[0].choice, choice);
    assert.equal(pending[0].attempts, 2);
  });

  test('resolving keeps how it was solved and takes it off the pending list', async () => {
    await errors.resolveErrors(1, '500', { resolution: 'continuada', fromStage: 'Ubicación', chosenAddress: 'Av. España, Santo Domingo Este', note: 'corregí el sector', mlUrl: 'https://ml.example/500' });
    assert.equal((await errors.listPendingErrors(1)).length, 0);
    const { rows } = await pg.pool.query("SELECT status, resolution, resolved_from_stage, chosen_address, resolution_note, ml_url, resolved_at FROM publish_errors WHERE property_id = '500'");
    assert.equal(rows.length, 2);
    for (const r of rows) {
      assert.equal(r.status, 'resuelto');
      assert.equal(r.resolution, 'continuada');
      assert.equal(r.resolved_from_stage, 'Ubicación');
      assert.equal(r.chosen_address, 'Av. España, Santo Domingo Este');
      assert.equal(r.resolution_note, 'corregí el sector');
      assert.equal(r.ml_url, 'https://ml.example/500');
      assert.ok(r.resolved_at);
    }
  });

  test('an unknown resolution is stored as published in a batch, and only the user\'s own errors close', async () => {
    await errors.recordError(1, 'b4', '700', 'Fotos', 'atasco', {});
    await errors.resolveErrors(2, '700', { resolution: 'descartada' });
    assert.equal((await errors.listPendingErrors(1)).length, 1);
    await errors.resolveErrors(1, '700', { resolution: 'otra cosa' });
    const { rows } = await pg.pool.query("SELECT resolution FROM publish_errors WHERE property_id = '700'");
    assert.equal(rows[0].resolution, 'publicada en lote');
  });
});
