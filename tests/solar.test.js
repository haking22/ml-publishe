const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { deriveOptionalSpecs, deriveLandAccess } = require('../src/browser/publisher');

describe('Solares', () => {
  test('access road comes only from words the listing actually uses', () => {
    assert.equal(deriveLandAccess('Solar con acceso por asfalto'), 'Asfalto');
    assert.equal(deriveLandAccess('Acceso en ripio, a 2 km'), 'Ripio');
    assert.equal(deriveLandAccess('Solar en Pantoja'), null);
  });

  test('a word inside another word is not an access road', () => {
    assert.equal(deriveLandAccess('Terreno con tierra fértil cerca del río'), 'Tierra');
    assert.equal(deriveLandAccess('Asfaltado nuevo en la calle'), null);
  });

  test('area goes to hectares, not square meters', () => {
    const specs = deriveOptionalSpecs({ propertyType: 'Solar', title: 'Solar', description: 'acceso asfalto', totalArea: 1089.07 });
    assert.equal(specs.numbers.TOTAL_AREA, 0.1089);
  });

  test('a solar without a stated access road defaults to Asfalto', () => {
    const specs = deriveOptionalSpecs({ propertyType: 'Solar', title: 'Solar en Pantoja', description: '', totalArea: 752.81 });
    assert.equal(specs.choices.LAND_ACCESS, 'Asfalto');
    assert.equal(specs.numbers.TOTAL_AREA, 0.0753);
  });

  test('a finca also gets an access road, Asfalto by default', () => {
    assert.equal(deriveOptionalSpecs({ propertyType: 'Finca', title: 'Finca en Pedro Brand', description: '' }).choices.LAND_ACCESS, 'Asfalto');
    assert.equal(deriveOptionalSpecs({ propertyType: 'Finca', title: 'Finca', description: 'camino de tierra' }).choices.LAND_ACCESS, 'Tierra');
  });
});
