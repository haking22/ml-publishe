const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { checkAlterEstate, propertyCountFrom, sessionFrom } = require('../src/browser/alterestate');

describe('AlterEstate check', () => {
  test('reads the property count from the page headline', () => {
    assert.equal(propertyCountFrom('Filtros\n10 captaciones.\nImportar'), 10);
    assert.equal(propertyCountFrom('1 captación'), 1);
    assert.equal(propertyCountFrom('1,250 captaciones'), 1250);
  });

  test('no headline gives no count', () => {
    assert.equal(propertyCountFrom('Cargando…'), null);
    assert.equal(propertyCountFrom(''), null);
  });

  test('the property list on screen means a session', () => {
    assert.deepEqual(sessionFrom('Búsqueda General 32 captaciones. Importar'), { loggedIn: true, properties: 32 });
  });

  test('the login form is not a session, even on the properties address', () => {
    const login = 'Bienvenido a AlterEstate Inicia sesión con tus credenciales Correo Electrónico * Contraseña * Iniciar Sesión';
    assert.deepEqual(sessionFrom(login), { loggedIn: false, properties: null });
  });

  test('without the app Chrome open it reports that and touches nothing', async () => {
    // User 9999 gets a debugging port nobody listens on.
    assert.deepEqual(await checkAlterEstate(9999), { open: false, loggedIn: false, properties: null });
  });
});
