const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { sessionFromProbe, checkSession } = require('../src/browser/chrome');

const LOGIN = 'https://www.mercadolibre.com/jms/mrd/lgz/login/H4sIAAAA/notregistered';

// A browser context whose request API answers like Mercado Libre does for the page where listings start.
const contextAnswering = (status, location) => ({
  request: { get: async () => ({ status: () => status, headers: () => (location ? { location } : {}) }) }
});

describe('Mercado Libre session probe', () => {
  test('a redirect to the login means there is no session', () => {
    assert.equal(sessionFromProbe(302, LOGIN), 'out');
    assert.equal(sessionFromProbe(301, 'https://www.mercadolibre.com.do/registration?x=1'), 'out');
    assert.equal(sessionFromProbe(307, '/login'), 'out');
  });

  test('a redirect anywhere else, or the page itself, means the session is open', () => {
    assert.equal(sessionFromProbe(302, 'https://www.mercadolibre.com.do/syi/core/list/step-one'), 'in');
    assert.equal(sessionFromProbe(200), 'in');
  });

  test('a word like "login" inside another path is not a login redirect', () => {
    assert.equal(sessionFromProbe(302, 'https://www.mercadolibre.com.do/syi/core/loginfo'), 'in');
  });

  test('a challenge or a server error says nothing about the session', () => {
    for (const status of [403, 429, 500, 503]) assert.equal(sessionFromProbe(status), 'unknown', String(status));
  });

  test('checkSession reads the answer of the browser context', async () => {
    assert.equal(await checkSession(contextAnswering(302, LOGIN)), 'out');
    assert.equal(await checkSession(contextAnswering(200)), 'in');
    assert.equal(await checkSession(contextAnswering(403)), 'unknown');
  });

  test('checkSession never throws: a network failure is "unknown", so it does not block a batch', async () => {
    const failing = { request: { get: async () => { throw new Error('net::ERR_INTERNET_DISCONNECTED'); } } };
    assert.equal(await checkSession(failing), 'unknown');
  });

  test('the probe does not follow redirects and does not fail on a status code', async () => {
    let options;
    const context = { request: { get: async (url, opts) => { options = { url, ...opts }; return { status: () => 200, headers: () => ({}) }; } } };
    await checkSession(context);
    assert.equal(options.maxRedirects, 0);
    assert.equal(options.failOnStatusCode, false);
    assert.match(options.url, /^https:\/\/www\.mercadolibre\.com\.do\/syi\/core\/list$/);
  });
});
