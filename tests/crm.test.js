const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { isCrmListUrl, idsFromText } = require('../src/browser/crm');

describe('CRM listing links', () => {
  test('accepts the CRM property list on a crm subdomain', () => {
    assert.equal(isCrmListUrl('https://crmv3.plusval.com.do/propiedades'), true);
    assert.equal(isCrmListUrl('https://crmv3.plusval.com.do/propiedades/'), true);
  });

  test('rejects other plusval hosts and single property pages', () => {
    assert.equal(isCrmListUrl('https://plusval.com.do/propiedades'), false);
    assert.equal(isCrmListUrl('https://crmv3.plusval.com.do/propiedad/50485'), false);
    assert.equal(isCrmListUrl('https://evil.example.com/propiedades'), false);
    assert.equal(isCrmListUrl('no es un link'), false);
  });
});

describe('IDs from CRM listing text', () => {
  test('reads each ID: label in order', () => {
    const text = 'Piantini\nID: 50485\nMonaco X\n\nNaco\nID: 50483\n';
    assert.deepEqual(idsFromText(text), ['50485', '50483']);
  });

  test('returns nothing when the text has no IDs', () => {
    assert.deepEqual(idsFromText('Bienvenido a nuestro CRM'), []);
  });
});
