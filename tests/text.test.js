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

  test('collapses extra blank lines and spaces', () => {
    assert.equal(toPlainText('Uno\n\n\n\nDos   tres'), 'Uno\n\nDos tres');
  });
});
