const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { toPlainText } = require('../src/backend/services/scraper');

describe('Plain-text descriptions', () => {
  test('removes markup, emoji and decorative symbols', () => {
    assert.equal(toPlainText('✅ Apartamento <b>nuevo</b> 🏠  en   Naco ➡ 2 hab.'), 'Apartamento nuevo en Naco 2 hab.');
  });

  test('keeps numbers, units and punctuation', () => {
    assert.equal(toPlainText('Precio: US$ 150,000, 75 m² (negociable).'), 'Precio: US$ 150,000, 75 m² (negociable).');
  });

  test('drops the stray question marks Plusval leaves where emoji were', () => {
    assert.equal(toPlainText('¡Haz de tu inversión una realidad en Naco! ??'), '¡Haz de tu inversión una realidad en Naco!');
    assert.equal(toPlainText('? Características del proyecto:'), 'Características del proyecto:');
  });

  test('keeps real Spanish questions', () => {
    assert.equal(toPlainText('¿Te interesa esta propiedad?'), '¿Te interesa esta propiedad?');
  });

  test('joins accents stored as a separate mark, which Mercado Libre rejects as emoji', () => {
    const text = toPlainText('Cancha de Pa\u0301del tenis, ban\u0303o');
    assert.equal(text, 'Cancha de Pádel tenis, baño');
    assert.equal(/\p{M}/u.test(text), false);
  });

  test('collapses extra blank lines and spaces', () => {
    assert.equal(toPlainText('Uno\n\n\n\nDos   tres'), 'Uno\n\nDos tres');
  });
});

describe('Plusval JS variables', () => {
  const { readJsVar } = require('../src/backend/services/scraper');

  test('decodes accents written as JS escapes', () => {
    assert.equal(readJsVar('var propertySector = "Av. Espa\\u00f1a";', 'propertySector'), 'Av. España');
  });

  test('plain text and unquoted numbers are left as they are', () => {
    assert.equal(readJsVar('var propertyCity = "Santo Domingo Este";', 'propertyCity'), 'Santo Domingo Este');
    assert.equal(readJsVar('var propertyLatitude = 18.47;', 'propertyLatitude'), '18.47');
  });

  test('a missing variable is null', () => {
    assert.equal(readJsVar('var other = "x";', 'propertySector'), null);
  });
});
