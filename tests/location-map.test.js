const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { LOCATION_FOR_CITY } = require('../src/browser/publisher');

// Mercado Libre's province list, as printed by the publisher when it could not find one (Duarte included).
const ML_PROVINCES = new Set([
  'Azua', 'Baoruco', 'Barahona', 'Dajabón', 'Distrito Nacional', 'Duarte', 'El Seibo', 'Elías Piña', 'Espaillat',
  'Hato Mayor', 'Independencia', 'La Altagracia', 'La Romana', 'La Vega', 'María Trinidad Sánchez', 'Monseñor Nouel',
  'Monte Plata', 'Montecristi', 'Pedernales', 'Peravia', 'Puerto Plata', 'Salcedo', 'Samaná', 'San Cristóbal',
  'San José de Ocoa', 'San Juan', 'San Pedro de Macorís', 'Santiago', 'Santiago Rodríguez', 'Santo Domingo',
  'Sánchez Ramírez', 'Valverde'
]);

describe('Plusval city to Mercado Libre province and city', () => {
  test('San Francisco de Macorís, written as Plusval spells it, goes to Duarte', () => {
    assert.deepEqual(LOCATION_FOR_CITY['San Fco. de Macoris'], ['Duarte', 'San Francisco de Macorís']);
  });

  test('every entry names a province Mercado Libre actually lists, and a city', () => {
    for (const [plusval, [province, city]] of Object.entries(LOCATION_FOR_CITY)) {
      assert.ok(ML_PROVINCES.has(province), `${plusval}: "${province}" no es una provincia de Mercado Libre`);
      assert.ok(city && city.trim(), `${plusval}: falta la ciudad`);
    }
  });
});

describe('A warm tab left mid-way', () => {
  const { ensureCategoryStep } = require('../src/browser/publisher');
  // A page where the category text is on screen (or not), recording what was searched.
  const pageShowing = visible => {
    const seen = [];
    return {
      seen,
      url: () => 'https://vendedores.mercadolibre.com.do/publicar-inmueble',
      getByText: (text, opts) => { seen.push([text, opts]); return { first: () => ({ waitFor: async () => { if (!visible) throw new Error('Timeout'); } }) }; }
    };
  };

  test('a tab that shows the first step is used as it is', async () => {
    const page = pageShowing(true);
    let restarted = 0;
    assert.equal(await ensureCategoryStep(page, { propertyType: 'Apartamento' }, async () => { restarted++; }), false);
    assert.equal(restarted, 0);
    assert.deepEqual(page.seen[0], ['Apartamentos', { exact: true }]);
  });

  test('a stale tab (no category on screen) starts over instead of waiting 30 s', async () => {
    const page = pageShowing(false);
    const restarted = [];
    assert.equal(await ensureCategoryStep(page, { propertyType: 'Apartamento' }, async p => { restarted.push(p); }), true);
    assert.deepEqual(restarted, [page]);
  });

  test('it looks for the category of the property type, with a fallback for unknown types', async () => {
    const page = pageShowing(true);
    await ensureCategoryStep(page, { propertyType: 'Tipo raro' }, async () => {});
    assert.equal(page.seen[0][0], 'Otras Propiedades');
  });
});
