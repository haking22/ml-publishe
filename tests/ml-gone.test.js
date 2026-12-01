const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { findGoneFromMercadoLibre } = require('../src/backend/services/ml-sync');

const row = (property_id, code, extra = {}) => ({
  property_id, ml_url: `https://vendedores.mercadolibre.com.do/MRD-${code}-x`, ml_item_id: null, deleted_at: null, ...extra
});

describe('findGoneFromMercadoLibre', () => {
  test('a row whose code is among the active listings is never checked', async () => {
    const checked = [];
    const r = await findGoneFromMercadoLibre({
      inventoryRows: [row('1', '760000001')],
      activeCodes: new Set(['760000001']),
      checkPresence: async code => { checked.push(code); return 'absent'; }
    });
    assert.deepEqual(checked, []);
    assert.deepEqual(r.quitar, []);
    assert.equal(r.presentes, 1);
  });

  test('a row missing from the active list and confirmed absent goes to quitar', async () => {
    const r = await findGoneFromMercadoLibre({
      inventoryRows: [row('1', '760000001')],
      activeCodes: new Set(),
      checkPresence: async () => 'absent'
    });
    assert.deepEqual(r.quitar, [{ property_id: '1', code: '760000001' }]);
  });

  test('a paused listing (present but not active) is kept', async () => {
    const r = await findGoneFromMercadoLibre({
      inventoryRows: [row('1', '760000001', { paused_at: new Date() })],
      activeCodes: new Set(),
      checkPresence: async () => 'present'
    });
    assert.deepEqual(r.quitar, []);
    assert.equal(r.presentes, 1);
  });

  test('an unknown answer keeps the row and is reported', async () => {
    const r = await findGoneFromMercadoLibre({
      inventoryRows: [row('1', '760000001')],
      activeCodes: new Set(),
      checkPresence: async () => 'unknown'
    });
    assert.deepEqual(r.quitar, []);
    assert.equal(r.sin_comprobar.length, 1);
    assert.equal(r.sin_comprobar[0].code, '760000001');
  });

  test('a check that throws keeps the row and reports the message', async () => {
    const r = await findGoneFromMercadoLibre({
      inventoryRows: [row('1', '760000001')],
      activeCodes: new Set(),
      checkPresence: async () => { throw new Error('Chrome no responde'); }
    });
    assert.deepEqual(r.quitar, []);
    assert.deepEqual(r.sin_comprobar, [{ code: '760000001', motivo: 'Chrome no responde' }]);
  });

  test('a captcha or stop while checking aborts the run instead of guessing', async () => {
    const blocked = Object.assign(new Error('captcha'), { blocked: true });
    await assert.rejects(findGoneFromMercadoLibre({
      inventoryRows: [row('1', '760000001')], activeCodes: new Set(),
      checkPresence: async () => { throw blocked; }
    }), /captcha/);
  });

  test('rows already removed or without a listing code are ignored', async () => {
    const checked = [];
    const r = await findGoneFromMercadoLibre({
      inventoryRows: [
        row('1', '760000001', { deleted_at: new Date() }),
        { property_id: '2', ml_url: null, ml_item_id: null, deleted_at: null },
        row('3', '760000003')
      ],
      activeCodes: new Set(),
      checkPresence: async code => { checked.push(code); return 'absent'; }
    });
    assert.deepEqual(checked, ['760000003']);
    assert.deepEqual(r.quitar.map(x => x.property_id), ['3']);
  });

  test('the code can come from ml_item_id when the url has none', async () => {
    const r = await findGoneFromMercadoLibre({
      inventoryRows: [{ property_id: '9', ml_url: null, ml_item_id: 'MRD-760000009', deleted_at: null }],
      activeCodes: new Set(),
      checkPresence: async () => 'absent'
    });
    assert.deepEqual(r.quitar, [{ property_id: '9', code: '760000009' }]);
  });

  test('stopping before the next row leaves the rest untouched', async () => {
    let stop = false;
    const r = await findGoneFromMercadoLibre({
      inventoryRows: [row('1', '760000001'), row('2', '760000002')],
      activeCodes: new Set(),
      shouldStop: () => stop,
      checkPresence: async () => { stop = true; return 'absent'; }
    });
    assert.deepEqual(r.quitar.map(x => x.property_id), ['1']);
    assert.equal(r.detenido, true);
  });
});
