const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { parseAvailability, readUntilTitle, isOwnListingUrl } = require('../src/backend/services/availability');

// A response whose body arrives in the given chunks, counting how many were read.
function chunked(chunks) {
  const state = { read: 0 };
  const body = new ReadableStream({
    pull(controller) {
      if (state.read === chunks.length) return controller.close();
      controller.enqueue(new TextEncoder().encode(chunks[state.read++]));
    },
  });
  return { res: new Response(body), state };
}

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

  test('stops reading once the title has arrived', async () => {
    const { res, state } = chunked(['<html><body><h1>Apartamento', ' en Naco</h1>', '<p>resto</p>', '</body></html>']);
    const html = await readUntilTitle(res);
    assert.equal(state.read, 2);
    assert.deepEqual(parseAvailability(html), { available: true, title: 'Apartamento en Naco' });
  });

  test('a listing that still resolves to its own URL is kept', () => {
    assert.equal(isOwnListingUrl('https://plusval.com.do/propiedad/50187', '50187'), true);
  });

  test('a listing redirected to the search page is not its own URL', () => {
    const search = 'https://plusval.com.do/buscar?disabled=1&action=1&location%5B%5D=s-144&type%5B%5D=1';
    assert.equal(isOwnListingUrl(search, '50254'), false);
  });

  test('reads the whole page when it has no title', async () => {
    const { res, state } = chunked(['<html><body>', '<p>No encontrado</p>', '</body></html>']);
    assert.equal(parseAvailability(await readUntilTitle(res)).available, false);
    assert.equal(state.read, 3);
  });
});
