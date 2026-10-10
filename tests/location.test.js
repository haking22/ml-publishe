const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { suggestionMatches } = require('../src/browser/publisher');

describe('Mercado Libre address suggestion', () => {
  test('accepts a suggestion that contains the sector, ignoring accents and case', () => {
    assert.equal(suggestionMatches('Serrallés, Santo Domingo, República Dominicana', 'Serralles', 'Distrito Nacional'), true);
    assert.equal(suggestionMatches('El Millón, Santo Domingo, República Dominicana', 'El Millon', 'Distrito Nacional'), true);
    assert.equal(suggestionMatches('Naco, Distrito Nacional', 'NACO', 'Distrito Nacional'), true);
  });

  test('tolerates abbreviations in the sector', () => {
    assert.equal(suggestionMatches('Urbanización Real, Santo Domingo', 'Urb. Real', 'Distrito Nacional'), true);
  });

  test('requires every meaningful word of a multi-word sector', () => {
    assert.equal(suggestionMatches('Arroyo Hondo Viejo, Santo Domingo', 'Arroyo hondo viejo', 'Distrito Nacional'), true);
    assert.equal(suggestionMatches('Arroyo Hondo, Santo Domingo', 'Arroyo hondo viejo', 'Distrito Nacional'), false);
  });

  test('a dashed sector matches its most specific part', () => {
    assert.equal(suggestionMatches('Costa Verde, Distrito Nacional', 'Independencia - Costa Verde', 'Distrito Nacional'), true);
    assert.equal(suggestionMatches('Piantini, Distrito Nacional', 'Independencia - Costa Verde', 'Distrito Nacional'), false);
  });

  test('rejects a different place', () => {
    assert.equal(suggestionMatches('Piantini, Santo Domingo', 'Naco', 'Distrito Nacional'), false);
    assert.equal(suggestionMatches('Bella Vista, Santo Domingo', 'Villa Marina', 'Distrito Nacional'), false);
  });

  test('uses the city when there is no sector', () => {
    assert.equal(suggestionMatches('Santo Domingo Este, Santo Domingo', null, 'Santo Domingo Este'), true);
    assert.equal(suggestionMatches('Santo Domingo Oeste, Santo Domingo', null, 'Santo Domingo Este'), false);
  });

  test('never matches when there is nothing to compare', () => {
    assert.equal(suggestionMatches('Naco, Distrito Nacional', null, null), false);
    assert.equal(suggestionMatches('Naco, Distrito Nacional', '', ''), false);
  });
});
