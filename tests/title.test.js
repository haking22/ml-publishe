const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { buildTitle, projectName, MAX_TITLE } = require('../src/backend/services/title');

const base = {
  title: 'Apartamento en venta en Naco', propertyType: 'Apartamento', operation: 'Venta',
  bedrooms: 2, bathrooms: 2, parking: 1, coveredArea: 98.4,
  location: { sector: 'Naco', city: 'Distrito Nacional' }
};

describe('Mercado Libre title', () => {
  test('puts type, operation, place and specs in the title', () => {
    assert.equal(buildTitle(base), 'Apartamento en Venta en Naco, Distrito Nacional - 2 Habitaciones - 2 Baños - 1 Parqueo - 98 m²');
  });

  test('uses singular for one room and one bathroom', () => {
    const t = buildTitle({ ...base, bedrooms: 1, bathrooms: 1, parking: null });
    assert.match(t, /1 Habitación - 1 Baño - 98 m²/);
  });

  test('two properties with the same Plusval title get different titles', () => {
    const a = buildTitle({ ...base, bedrooms: 1, coveredArea: 60 });
    const b = buildTitle({ ...base, bedrooms: 3, coveredArea: 140 });
    assert.notEqual(a, b);
  });

  test('never exceeds the limit and never cuts a word', () => {
    const t = buildTitle({ ...base, location: { sector: 'Urbanización Residencial Los Jardines del Norte Extendido', city: 'Santo Domingo Norte' } });
    assert.ok(t.length <= MAX_TITLE);
    assert.ok(!/ [-,]?$/.test(t));
  });

  test('keeps the project name written before a colon', () => {
    const t = buildTitle({ ...base, title: 'QUINTAS DEL VALLE: Proyecto de casas en la Autopista Duarte', propertyType: 'Casa', location: { sector: 'Autopista Duarte', city: 'Santo Domingo' } });
    assert.ok(t.startsWith('Quintas Del Valle - Casa en Venta'));
  });

  test('a plain sentence is not taken as a project name', () => {
    assert.equal(projectName('Apartamento en venta. Naco, con vista'), null);
    assert.equal(projectName('Proyecto de apartamentos en D.N Don Honorio'), null);
  });

  test('rents are labelled as rentals', () => {
    assert.match(buildTitle({ ...base, propertyType: 'Local Comercial', operation: 'Alquiler' }), /^Local Comercial en Alquiler en Naco/);
  });

  test('keeps the original title when the type is unknown', () => {
    assert.equal(buildTitle({ title: 'Naves TopWarehouses', propertyType: null }), 'Naves TopWarehouses');
  });

  test('keeps the original title when there is no place or specs', () => {
    assert.equal(buildTitle({ title: 'Solar en venta', propertyType: 'Solar', operation: null, location: {} }), 'Solar en venta');
  });

  test('ignores zero or missing numbers', () => {
    const t = buildTitle({ ...base, bedrooms: 0, bathrooms: null, parking: 0, coveredArea: 0, totalArea: 0 });
    assert.equal(t, 'Apartamento en Venta en Naco, Distrito Nacional');
  });
});
