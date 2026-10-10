const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { parseAvailability } = require('../src/backend/services/availability');

describe('Plusval availability', () => {
  test('a page with a title is available', () => {
    const r = parseAvailability('<html><body><h1> Apartamento en Naco </h1></body></html>');
    assert.deepEqual(r, { available: true, title: 'Apartamento en Naco' });
  });

  test('a page without a title is unavailable', () => {
    assert.deepEqual(parseAvailability('<html><body><p>No encontrado</p></body></html>'), { available: false, title: null });
  });

  test('empty or missing HTML is unavailable, never a crash', () => {
    assert.equal(parseAvailability('').available, false);
    assert.equal(parseAvailability(undefined).available, false);
  });
});
