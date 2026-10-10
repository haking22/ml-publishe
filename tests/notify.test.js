const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { buildNotificationScript } = require('../src/backend/notify');

describe('System notification script', () => {
  test('builds a display notification with title and body', () => {
    assert.equal(
      buildNotificationScript('ML Publisher', 'Propiedad 50485 falló'),
      'display notification "Propiedad 50485 falló" with title "ML Publisher"'
    );
  });

  test('escapes quotes and backslashes so the text cannot break the command', () => {
    const script = buildNotificationScript('Título "x"', 'a\\b "c"');
    assert.equal(script, 'display notification "a\\\\b \\"c\\"" with title "Título \\"x\\""');
  });

  test('flattens line breaks into one line', () => {
    assert.equal(buildNotificationScript('t', 'uno\ndos'), 'display notification "uno dos" with title "t"');
  });
});
