const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestPg } = require('./helpers/pg');
const { fieldChanges } = require('../src/browser/publisher');

// Real PostgreSQL (embedded). The environment must be set before the app modules load.
const PG_PORT = 55000 + Math.floor(Math.random() * 4000);
process.env.DATABASE_URL = `postgresql://postgres:test@localhost:${PG_PORT}/mlpub_test`;
process.env.NODE_ENV = 'test';

describe('what the user changed in a section', () => {
  const before = [
    { kind: 'choice', label: 'Disposición', value: 'Elegir' },
    { kind: 'radio', label: 'Amueblado', value: 'No' },
    { kind: 'check', label: 'Acepta mascotas', value: 'no' },
    { kind: 'text', label: 'Título', value: 'Casa en venta ID 1' }
  ];

  test('a list, radio or checkbox the user set is learned', () => {
    const after = [
      { kind: 'choice', label: 'Disposición', value: 'Frente' },
      { kind: 'radio', label: 'Amueblado', value: 'Sí' },
      { kind: 'check', label: 'Acepta mascotas', value: 'sí' },
      { kind: 'text', label: 'Título', value: 'Casa en venta ID 1' }
    ];
    assert.deepEqual(fieldChanges(before, after), [
      { kind: 'choice', label: 'Disposición', value: 'Frente' },
      { kind: 'radio', label: 'Amueblado', value: 'Sí' },
      { kind: 'check', label: 'Acepta mascotas', value: 'sí' }
    ]);
  });

  test('typed text is never learned: it belongs to that property', () => {
    assert.deepEqual(fieldChanges(before, [{ kind: 'text', label: 'Título', value: 'Otro título' }]), []);
  });

  test('fields left as they were, or emptied back to a placeholder, are not learned', () => {
    assert.deepEqual(fieldChanges(before, before), []);
    assert.deepEqual(fieldChanges([{ kind: 'choice', label: 'X', value: 'A' }], [{ kind: 'choice', label: 'X', value: 'Seleccionar' }]), []);
  });

  test('without the section as it failed there is nothing to compare', () => {
    assert.deepEqual(fieldChanges(undefined, before), []);
  });
});

describe('fixes learned from the user', () => {
  let pg, memory;
  before(async () => {
    pg = await startTestPg({ port: PG_PORT });
    memory = require('../src/backend/fix-memory');
    await pg.pool.query("INSERT INTO users (id, username, password_hash) VALUES (1, 'u1', 'x')");
  });
  after(async () => { await pg.stop(); });

  const fix = { task: 'title_task', kind: 'choice', label: 'Disposición', value: 'Frente' };

  test('nothing is known for a type the user never fixed', async () => {
    assert.deepEqual(await memory.findLearnedFixes('Casa'), []);
  });

  test('a fix is found again for the same property type only', async () => {
    assert.equal(await memory.learnFixes('Casa', [fix], 1, '50299'), 1);
    assert.deepEqual(await memory.findLearnedFixes('Casa'), [fix]);
    assert.deepEqual(await memory.findLearnedFixes('Apartamento'), []);
  });

  test('a later fix of the same field replaces the value', async () => {
    await memory.learnFixes('Casa', [{ ...fix, value: 'Contrafrente' }], 1, '50347');
    assert.deepEqual(await memory.findLearnedFixes('Casa'), [{ ...fix, value: 'Contrafrente' }]);
  });

  test('a use is counted when a learned fix helped publish', async () => {
    await memory.countFixUses('Casa', [fix]);
    const { rows } = await pg.pool.query('SELECT uses FROM learned_fixes');
    assert.equal(rows[0].uses, 1);
  });
});
