const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { chooseOption } = require('../src/browser/publisher');

describe('Choosing a city or neighborhood in the missing-data dialog', () => {
  test('an exact match wins', () => {
    assert.equal(chooseOption(['Santiago Rodríguez', 'Santiago'], 'Santiago'), 'Santiago');
  });

  test('Plusval says Santiago and Mercado Libre lists the full name', () => {
    assert.equal(chooseOption(['Santiago de los Caballeros'], 'Santiago'), 'Santiago de los Caballeros');
  });

  test('between several that start the same, the closest name wins', () => {
    assert.equal(chooseOption(['Santiago Rodríguez', 'Santiago de los Caballeros'], 'Santiago'), 'Santiago Rodríguez');
  });

  test('accents and case do not matter', () => {
    assert.equal(chooseOption(['Higüey', 'Salvaleón de Higüey'], 'higuey'), 'Higüey');
  });

  test('an option that merely contains the name is accepted when nothing starts with it', () => {
    assert.equal(chooseOption(['Salvaleón de Higüey', 'Otro'], 'Higüey'), 'Salvaleón de Higüey');
  });

  test('a single unrelated option is taken, several unrelated ones are not', () => {
    assert.equal(chooseOption(['Centro'], 'Canabacoa'), 'Centro');
    assert.equal(chooseOption(['Centro', 'Los Jardines'], 'Canabacoa'), null);
  });

  test('nothing to choose from gives no answer', () => {
    assert.equal(chooseOption([], 'Canabacoa'), null);
    assert.equal(chooseOption(['Centro'], ''), null);
  });
});

const { continueBlocked } = require('../src/browser/publisher');

// A page stub whose Continuar button turns enabled after `enableAfterMs` (never when null).
function pageWithButton(enableAfterMs, present = true) {
  let elapsed = 0;
  return {
    waitForTimeout: async ms => { elapsed += ms; },
    locator: () => ({
      count: async () => (present ? 1 : 0),
      isDisabled: async () => enableAfterMs === null || elapsed < enableAfterMs
    })
  };
}

describe('Deciding whether the neighborhood is needed', () => {
  test('Continuar already enabled: the neighborhood is left empty', async () => {
    assert.equal(await continueBlocked(pageWithButton(0), 'location_task'), false);
  });

  test('Continuar that unlocks a moment after the city does not need the neighborhood', async () => {
    assert.equal(await continueBlocked(pageWithButton(1000), 'location_task'), false);
  });

  test('Continuar that stays disabled needs the neighborhood', async () => {
    assert.equal(await continueBlocked(pageWithButton(null), 'location_task'), true);
  });

  test('a slow list such as Gazcue that unlocks after 6 seconds is waited for', async () => {
    assert.equal(await continueBlocked(pageWithButton(6000), 'location_task'), false);
  });

  test('Continuar still locked after the full wait asks the user for the neighborhood', async () => {
    assert.equal(await continueBlocked(pageWithButton(9000), 'location_task'), true);
  });

  test('no Continuar on the page is not treated as blocked', async () => {
    assert.equal(await continueBlocked(pageWithButton(null, false), 'location_task'), false);
  });
});
