const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { deriveOptionalSpecs, deriveAmenitySwitches } = require('../src/browser/publisher');

const base = { propertyType: 'Apartamento', title: 'Apartamento en venta en Naco', description: '' };

describe('Optional Mercado Libre specs from Plusval text', () => {
  test('a plain apartment only gets its type', () => {
    assert.deepEqual(deriveOptionalSpecs(base), { numbers: {}, choices: { APARTMENT_PROPERTY_SUBTYPE: 'Departamento' } });
  });

  test('title keywords refine the type', () => {
    assert.equal(deriveOptionalSpecs({ ...base, title: 'Apartamento tipo loft en venta' }).choices.APARTMENT_PROPERTY_SUBTYPE, 'Loft');
    assert.equal(deriveOptionalSpecs({ ...base, title: 'Apartamento tipo estudio en Naco' }).choices.APARTMENT_PROPERTY_SUBTYPE, 'Monoambiente');
    assert.equal(deriveOptionalSpecs({ ...base, propertyType: 'Penthouse', title: 'Penthouse en Don Honorio' }).choices.APARTMENT_PROPERTY_SUBTYPE, 'Penthhouse');
  });

  test('duplex and triplex also set the number of levels', () => {
    assert.deepEqual(deriveOptionalSpecs({ ...base, title: 'Apartamento dúplex en Piantini' }).numbers, { FLOORS: 2 });
    assert.deepEqual(deriveOptionalSpecs({ ...base, title: 'Apartamento tríplex en Piantini' }).numbers, { FLOORS: 3 });
  });

  test('"a estrenar" means zero years, a floor number is read only when it has digits', () => {
    const specs = deriveOptionalSpecs({ ...base, title: 'Apartamento nuevo a estrenar en piso 13', description: 'Piso de porcelanato' });
    assert.deepEqual(specs.numbers, { PROPERTY_AGE: 0, UNIT_FLOOR: 13 });
  });

  test('"piso de mármol" is not a floor number', () => {
    assert.equal(deriveOptionalSpecs({ ...base, description: 'Piso de mármol en toda la unidad' }).numbers.UNIT_FLOOR, undefined);
  });

  test('security is only set when the text says 24 hours', () => {
    assert.equal(deriveOptionalSpecs({ ...base, description: 'Cuenta con seguridad 24 horas.' }).choices.SECURITY_TYPE, '24 horas');
    assert.equal(deriveOptionalSpecs({ ...base, description: 'Cámara de seguridad común.' }).choices.SECURITY_TYPE, undefined);
  });

  test('unknown data is left out, never guessed', () => {
    const { numbers, choices } = deriveOptionalSpecs({ propertyType: 'Casa', title: 'Casa en venta', description: '' });
    assert.deepEqual(numbers, {});
    assert.deepEqual(choices, {});
  });
});

describe('Amenity switches from Plusval amenities', () => {
  const ids = amenities => deriveAmenitySwitches({ amenities }).map(s => s.id).sort();

  test('maps the amenities Mercado Libre has a switch for', () => {
    assert.deepEqual(ids(['Balcón', 'Cuarto de Servicio', 'Gas Común con Medidor', 'Madera Preciosa']), ['HAS_BALCONY', 'HAS_MAID_ROOM', 'HAS_NATURAL_GAS']);
  });

  test('ignores accents and case, and keeps each switch once', () => {
    assert.deepEqual(ids(['PISCINA', 'Gimnasio', 'ascensor', 'Piscina']), ['HAS_GYM', 'HAS_LIFT', 'HAS_SWIMMING_POOL']);
  });

  test('walking closet is a dressing room, not a closet', () => {
    assert.deepEqual(ids(['Walking Closet']), ['HAS_DRESSING_ROOM']);
    assert.deepEqual(ids(['Closets']), ['HAS_CLOSETS']);
  });

  test('a pre-installation is not air conditioning', () => {
    assert.deepEqual(ids(['Pre-instalación de aire acondicionado']), []);
    assert.deepEqual(ids(['Aire acondicionado']), ['HAS_AIR_CONDITIONING']);
  });

  test('ambiguous or unknown names set nothing', () => {
    assert.deepEqual(ids(['Lavandería', 'Madera Preciosa']), []);
    assert.deepEqual(deriveAmenitySwitches({}), []);
  });

  test('a .5 in the bathrooms turns on the half bath switch', () => {
    assert.deepEqual(deriveAmenitySwitches({ bathrooms: 2.5 }).map(s => s.id), ['HAS_HALF_BATH']);
    assert.deepEqual(deriveAmenitySwitches({ bathrooms: 2 }), []);
    assert.deepEqual(deriveAmenitySwitches({ bathrooms: null }), []);
  });

  test('reads unit features from the description list, not project-wide ones', () => {
    const description = 'Distribución:\n• Sala / Comedor\n• Habitación principal con walking closet\n• Área de lavado\n• ½ baño de visitas\n• Lobby climatizado y amueblado\n• Pre-instalación de aire acondicionado';
    assert.deepEqual(deriveAmenitySwitches({ description }).map(s => s.id).sort(), ['HAS_DINNING_ROOM', 'HAS_DRESSING_ROOM', 'HAS_HALF_BATH', 'HAS_LAUNDRY']);
  });
});
