const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { notify, whatsappBody, whatsappConfig, emailConfig } = require('../src/backend/notify');

const env = {
  SMTP_USER: 'a@example.com', SMTP_PASS: 'x', NOTIFY_EMAIL_TO: 'b@example.com',
  WHATSAPP_TOKEN: 't', WHATSAPP_PHONE_ID: '123', NOTIFY_WHATSAPP_TO: '+1 (809) 555-0100'
};

describe('avisos', () => {
  test('a channel without all its settings is off', () => {
    assert.equal(emailConfig({ SMTP_USER: 'a@example.com' }), null);
    assert.equal(whatsappConfig({ WHATSAPP_TOKEN: 't' }), null);
    assert.equal(whatsappConfig(env).to, '18095550100');
  });

  test('sends by both channels and reports which delivered', async () => {
    const sent = await notify('x', 'y', { env, email: async () => {}, whatsapp: async () => {} });
    assert.deepEqual(sent.sort(), ['WhatsApp', 'correo']);
  });

  test('a channel that fails never throws and does not block the other', async () => {
    const sent = await notify('x', 'y', { env, email: async () => { throw new Error('smtp caído'); }, whatsapp: async () => {} });
    assert.deepEqual(sent, ['WhatsApp']);
  });

  test('nothing real is sent under the test runner', async () => {
    assert.deepEqual(await notify('x', 'y', { env: { ...env, NODE_TEST_CONTEXT: '1' } }), []);
  });

  test('a template gets the message on one line', () => {
    const body = whatsappBody({ to: '1', template: 'aviso', lang: 'es' }, 'uno\n\ndos');
    assert.equal(body.template.components[0].parameters[0].text, 'uno dos');
    assert.equal(whatsappBody({ to: '1', template: '' }, 'hola').text.body, 'hola');
  });
});
