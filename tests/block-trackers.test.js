const test = require('node:test');
const assert = require('node:assert');
const { BLOCKED_TRACKERS } = require('../src/browser/chrome');

// Chrome's blocked-URL patterns use * as a wildcard over the whole URL.
const blocked = url => BLOCKED_TRACKERS.some(p => new RegExp(`^${p.split('*').map(s => s.replace(/[.?+^$()[\]{}|\\/]/g, '\\$&')).join('.*')}$`).test(url));

test('blocks the form telemetry and session recording', () => {
  assert.ok(blocked('https://static.hotjar.com/c/hotjar-1.js'));
  assert.ok(blocked('https://o11y-proxy-otel-frontend.meli.com/v1/traces'));
  assert.ok(blocked('https://events.mercadolibre.com/tracks'));
});

test('never blocks what the listing form needs', () => {
  for (const url of [
    'https://maps.googleapis.com/maps/api/js?key=x',
    'https://api.mercadolibre.com/items',
    'https://http2.mlstatic.com/frontend-assets/app.js',
    'https://vendedores.mercadolibre.com.do/publicar-inmueble',
    'https://www.mercadolibre.com.do/syi/core/list'
  ]) assert.ok(!blocked(url), url);
});
