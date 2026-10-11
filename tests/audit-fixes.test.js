const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
// auth loads the database module, which needs a URL; these tests never query it.
process.env.DATABASE_URL ||= 'postgres://test@127.0.0.1:1/test';
const { publishProperty } = require('../src/browser/publisher');
const auth = require('../src/backend/auth');

describe('Fixes from the code audit', () => {
  test('a property without price stops before opening any form', async () => {
    // No Chrome is running in tests: reaching connect() would throw instead of returning.
    const result = await publishProperty({ id: '777', price: null, images: [], location: {} }, () => {}, { phone: '8091234567' }, 1);
    assert.equal(result.published, false);
    assert.equal(result.stopped, true);
    assert.match(result.message, /no da precio/);
  });

  test('a price of 0 also stops', async () => {
    const result = await publishProperty({ id: '778', price: 0, images: [], location: {} }, () => {}, { phone: '8091234567' }, 1);
    assert.equal(result.published, false);
  });

  test('a malformed session cookie means no session instead of an error', () => {
    assert.equal(auth.currentUser({ headers: { cookie: 'mlp_session=%E0%A4%A' } }), null);
  });
});
