const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestPg } = require('./helpers/pg');
const { readLocation } = require('../src/browser/publisher');

// Real PostgreSQL (embedded). The environment must be set before the app modules load.
const PG_PORT = 55000 + Math.floor(Math.random() * 4000);
process.env.DATABASE_URL = `postgresql://postgres:test@localhost:${PG_PORT}/mlpub_test`;
process.env.NODE_ENV = 'test';

let pg, memory;

describe('locations learned from the user', () => {
  before(async () => {
    pg = await startTestPg({ port: PG_PORT });
    memory = require('../src/backend/location-memory');
    await pg.pool.query("INSERT INTO users (id, username, password_hash) VALUES (1, 'u1', 'x')");
  });
  after(async () => { await pg.stop(); });

  const lucerna = { sector: 'Res. Lucerna', city: 'Santo Domingo Este' };

  test('nothing is known for a sector the user never fixed', async () => {
    assert.equal(await memory.findLearnedLocation(lucerna), null);
  });

  test('a fix is found again for the same sector and city, ignoring accents and case', async () => {
    await memory.learnLocation(lucerna, { address: 'Residencial Lucerna, Santo Domingo Este', state: 'Santo Domingo', city: 'Santo Domingo Este', neighborhood: 'Lucerna' }, 1, '49903');
    const found = await memory.findLearnedLocation({ sector: 'RES. LUCERNA', city: 'santo domingo este' });
    assert.deepEqual(found, { address: 'Residencial Lucerna, Santo Domingo Este', state: 'Santo Domingo', city: 'Santo Domingo Este', neighborhood: 'Lucerna' });
  });

  test('a later fix keeps the parts it does not bring', async () => {
    await memory.learnLocation(lucerna, { address: 'Lucerna, Santo Domingo Este', neighborhood: null }, 1, '49904');
    const found = await memory.findLearnedLocation(lucerna);
    assert.equal(found.address, 'Lucerna, Santo Domingo Este');
    assert.equal(found.neighborhood, 'Lucerna');
  });

  test('a fix with nothing in it is not learned', async () => {
    assert.equal(await memory.learnLocation({ sector: 'Naco', city: 'Distrito Nacional' }, { address: ' ' }, 1, '1'), false);
    assert.equal(await memory.findLearnedLocation({ sector: 'Naco', city: 'Distrito Nacional' }), null);
  });

  test('each publication that used it counts a use', async () => {
    await memory.countUse(lucerna);
    await memory.countUse(lucerna);
    const { rows } = await pg.pool.query('SELECT uses FROM learned_locations WHERE location_key = $1', [memory.keyOf(lucerna)]);
    assert.equal(rows[0].uses, 2);
  });
});

describe('reading the location the user set in the form', () => {
  // The Estado, Ciudad and Barrio fields show their value, or "Escribe …" when empty.
  const fakePage = ({ address, fields }) => ({
    getByPlaceholder: () => ({ inputValue: async () => address }),
    locator: selector => ({
      first: () => ({
        count: async () => (selector in fields ? 1 : 0),
        isVisible: async () => true,
        innerText: async () => fields[selector]
      })
    })
  });

  test('keeps the address and the filled fields, and leaves empty ones out', async () => {
    const page = fakePage({ address: ' Santo Domingo Este ', fields: { '#state-trigger': 'Santo Domingo', '#city-trigger': 'Santo Domingo Este', '#neighborhood-trigger': 'Escribe el barrio.' } });
    assert.deepEqual(await readLocation(page), { address: 'Santo Domingo Este', state: 'Santo Domingo', city: 'Santo Domingo Este', neighborhood: null });
  });

  test('a form without the extra fields gives only the address', async () => {
    assert.deepEqual(await readLocation(fakePage({ address: 'Naco, Distrito Nacional', fields: {} })), { address: 'Naco, Distrito Nacional', state: null, city: null, neighborhood: null });
  });
});
