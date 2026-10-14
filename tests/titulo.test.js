const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { shortenTitle, MAX_TITLE } = require('../scripts/alterestate/titulo');

describe('Título del anuncio', () => {
  test('un título de hasta 80 caracteres no cambia', () => {
    const title = 'Apartamento en Venta de 2 Habitaciones con Vista al Mar en La Esperilla';
    assert.ok(title.length <= MAX_TITLE);
    assert.equal(shortenTitle(title), title);
  });

  test('un título largo se corta en una palabra completa y no pasa de 80', () => {
    const title = 'Amplio e Iluminado apartamento de venta en Piantini, piso alto, 5 parqueos y terraza con vista panorámica';
    const short = shortenTitle(title);
    assert.ok(short.length <= MAX_TITLE, short);
    assert.ok(title.startsWith(short), short);
    assert.ok(/\S$/.test(short));
  });

  test('no termina en una palabra de enlace', () => {
    const short = shortenTitle('Apartamento en venta en el sector Mirador Norte, Santo Domingo, con 3 habitaciones y balcón');
    assert.ok(short.length <= MAX_TITLE, short);
    assert.doesNotMatch(short, /\b(de|en|con|y|la|el|del|para)$/i);
  });

  test('un título corto solo pierde los espacios sobrantes', () => {
    assert.equal(shortenTitle('  Casa   en venta  '), 'Casa en venta');
  });

  test('un título largo no termina en coma ni punto', () => {
    const short = shortenTitle('Apartamento amueblado en venta en La Esperilla, Distrito Nacional, vista al mar, torre con amenidades');
    assert.ok(short.length <= MAX_TITLE, short);
    assert.doesNotMatch(short, /[.,;:\-–]$/);
  });

  test('un título vacío da texto vacío', () => {
    assert.equal(shortenTitle(''), '');
    assert.equal(shortenTitle(undefined), '');
  });

  test('un título justo de 80 caracteres no se corta', () => {
    const exact = 'a'.repeat(40) + ' ' + 'b'.repeat(39);
    assert.equal(exact.length, 80);
    assert.equal(shortenTitle(exact), exact);
  });
});
