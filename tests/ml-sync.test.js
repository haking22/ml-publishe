const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { syncInventory, plusvalIdFrom, mlCodeOf } = require('../src/backend/services/ml-sync');

const listing = (code, title = `Anuncio ${code}`) => ({ code, title, url: `https://casa.mercadolibre.com.do/MRD-${code}-x-_JM` });

// Fakes: no Mercado Libre, no Plusval and no database are touched.
function setup({ listings, inventory = [], descriptions = {}, availability = {}, apply = false, extra = {} }) {
  const calls = { fetched: [], checked: [], inserted: [] };
  const run = () => syncInventory({
    listings,
    inventoryRows: inventory,
    fetchDescription: async l => {
      calls.fetched.push(l.code);
      const d = descriptions[l.code];
      if (d instanceof Error) throw d;
      return d ?? '';
    },
    checkAvailability: async id => { calls.checked.push(id); return availability[id] ?? { available: true }; },
    insertIfMissing: async row => { calls.inserted.push(row.property_id); return true; },
    apply,
    ...extra
  });
  return { run, calls };
}

describe('reading codes and ids', () => {
  test('mlCodeOf reads the MRD number from a url or a code', () => {
    assert.equal(mlCodeOf('https://casa.mercadolibre.com.do/MRD-760763918-algo-_JM?x=1'), '760763918');
    assert.equal(mlCodeOf('MRD760763918'), '760763918');
    assert.equal(mlCodeOf(null), null);
  });

  test('plusvalIdFrom takes the last "ID: n" of the description', () => {
    assert.equal(plusvalIdFrom('Texto ... ID: 50313'), '50313');
    assert.equal(plusvalIdFrom('Ref ID: 11111 más texto\n\nID: 50313'), '50313');
    assert.equal(plusvalIdFrom('sin identificador'), null);
    assert.equal(plusvalIdFrom(undefined), null);
  });
});

describe('syncInventory', () => {
  test('a listing already in the inventory is counted and never fetched', async () => {
    const { run, calls } = setup({
      listings: [listing('760000111')],
      inventory: [{ property_id: '1', ml_url: 'https://x/MRD-760000111-y', deleted_at: null }]
    });
    const r = await run();
    assert.equal(r.leidos, 1);
    assert.equal(r.ya_en_inventario, 1);
    assert.deepEqual(calls.fetched, []);
  });

  test('a row removed from the inventory still counts as existing and is never touched', async () => {
    const { run, calls } = setup({
      listings: [listing('760000111')],
      inventory: [{ property_id: '1', ml_url: 'https://x/MRD-760000111-y', deleted_at: new Date() }],
      apply: true
    });
    const r = await run();
    assert.equal(r.ya_en_inventario, 1);
    assert.deepEqual(calls.inserted, []);
  });

  test('an unknown listing is only reported when apply is false', async () => {
    const { run, calls } = setup({ listings: [listing('222')], descriptions: { 222: 'Casa bonita\n\nID: 50001' } });
    const r = await run();
    assert.deepEqual(r.por_agregar.map(x => x.id), ['50001']);
    assert.deepEqual(r.agregados, []);
    assert.deepEqual(calls.inserted, []);
  });

  test('an unknown listing available on Plusval is inserted when apply is true', async () => {
    const { run, calls } = setup({ listings: [listing('222')], descriptions: { 222: 'ID: 50001' }, apply: true });
    const r = await run();
    assert.deepEqual(r.agregados, ['50001']);
    assert.deepEqual(calls.inserted, ['50001']);
  });

  test('no readable Plusval id goes to sin_id and is never inserted', async () => {
    const { run, calls } = setup({ listings: [listing('333')], descriptions: { 333: 'sin id' }, apply: true });
    const r = await run();
    assert.deepEqual(r.sin_id, ['333']);
    assert.deepEqual(calls.inserted, []);
  });

  test('a property no longer on Plusval goes to no_disponibles with a reason', async () => {
    const { run, calls } = setup({
      listings: [listing('444')], descriptions: { 444: 'ID: 50002' },
      availability: { 50002: { available: false } }, apply: true
    });
    const r = await run();
    assert.equal(r.no_disponibles[0].id, '50002');
    assert.match(r.no_disponibles[0].motivo, /Plusval/);
    assert.deepEqual(calls.inserted, []);
  });

  test('a Plusval check that cannot be completed is reported, not inserted', async () => {
    const { run, calls } = setup({
      listings: [listing('555')], descriptions: { 555: 'ID: 50003' },
      availability: { 50003: { available: null } }, apply: true
    });
    const r = await run();
    assert.match(r.no_disponibles[0].motivo, /no se pudo comprobar/i);
    assert.deepEqual(calls.inserted, []);
  });

  test('a Plusval id that already has a row (other listing) is not inserted again', async () => {
    const { run, calls } = setup({
      listings: [listing('666')], descriptions: { 666: 'ID: 50004' },
      inventory: [{ property_id: '50004', ml_url: 'https://x/MRD-999-y', deleted_at: null }], apply: true
    });
    const r = await run();
    assert.equal(r.ya_existe_por_id[0].id, '50004');
    assert.deepEqual(calls.inserted, []);
    assert.deepEqual(calls.checked, []);
  });

  test('two listings with the same Plusval id insert it once', async () => {
    const { run, calls } = setup({
      listings: [listing('701'), listing('702')], descriptions: { 701: 'ID: 50005', 702: 'ID: 50005' }, apply: true
    });
    const r = await run();
    assert.deepEqual(calls.inserted, ['50005']);
    assert.deepEqual(r.agregados, ['50005']);
    assert.equal(r.ya_existe_por_id.length, 1);
  });

  test('a failing page read is reported and the rest continues', async () => {
    const { run } = setup({
      listings: [listing('801'), listing('802')],
      descriptions: { 801: new Error('timeout'), 802: 'ID: 50006' }
    });
    const r = await run();
    assert.equal(r.errores[0].code, '801');
    assert.deepEqual(r.por_agregar.map(x => x.id), ['50006']);
  });

  test('a verification page (captcha) stops the whole run with its message', async () => {
    const blocked = Object.assign(new Error('Mercado Libre pidió verificación'), { blocked: true });
    const { run } = setup({ listings: [listing('901'), listing('902')], descriptions: { 901: blocked } });
    await assert.rejects(run, /verificaci/i);
  });

  test('zero listings is treated as a read failure, not an empty account', async () => {
    const { run } = setup({ listings: [] });
    await assert.rejects(run, /0 anuncios|ningún anuncio/i);
  });

  test('shouldStop ends the run early and says so', async () => {
    let n = 0;
    const { run, calls } = setup({
      listings: [listing('a1'), listing('a2'), listing('a3')],
      descriptions: { a1: 'ID: 1001', a2: 'ID: 1002', a3: 'ID: 1003' },
      extra: { shouldStop: () => ++n > 1 }
    });
    const r = await run();
    assert.equal(r.detenido, true);
    assert.equal(calls.fetched.length, 1);
  });

  test('progress is reported for every listing', async () => {
    const events = [];
    const { run } = setup({
      listings: [listing('b1'), listing('b2')], descriptions: { b1: 'ID: 2001', b2: 'ID: 2002' },
      extra: { onProgress: e => events.push(e) }
    });
    await run();
    assert.equal(events.at(-1).done, 2);
    assert.equal(events.at(-1).total, 2);
  });

  test('a second listing of an unavailable property gets its own row and Desactivar', async () => {
    const { run } = setup({
      listings: [listing('111111'), listing('222222')],
      descriptions: { 111111: 'ID: 5000', 222222: 'ID: 5000' },
      availability: { 5000: { available: false } }
    });
    const r = await run();
    assert.deepEqual(r.no_disponibles.map(x => x.code), ['111111', '222222']);
    assert.equal(r.no_disponibles[1].motivo, 'Ya no está en Plusval');
    assert.equal(r.ya_existe_por_id.length, 0);
  });

  test('a failed Plusval check does not hide the second listing of that property', async () => {
    let failOnce = true;
    const r = await syncInventory({
      listings: [listing('333333'), listing('444444')],
      inventoryRows: [],
      fetchDescription: async () => 'ID: 6000',
      checkAvailability: async () => {
        if (failOnce) { failOnce = false; throw new Error('red caída'); }
        return { available: true };
      },
      insertIfMissing: async () => true
    });
    assert.equal(r.errores.length, 1);
    assert.deepEqual(r.por_agregar.map(x => x.code), ['444444']);
  });

  test('a closed Chrome ends the run with one error instead of one per listing', async () => {
    const closed = new Error('Target page, context or browser has been closed');
    const { run } = setup({ listings: [listing('777777'), listing('888888')], descriptions: { 777777: closed, 888888: closed } });
    await assert.rejects(run, /has been closed/);
  });
});
