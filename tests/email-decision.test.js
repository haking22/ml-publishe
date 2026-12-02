const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { askByEmail, buildOptions, parseReply, repliesEnabled } = require('../src/backend/email-decision');

const env = { SMTP_USER: 'a@example.com', SMTP_PASS: 'x', NOTIFY_EMAIL_TO: 'b@example.com' };
const info = { propertyId: '1', userId: 3, message: 'sin dirección', choice: { options: ['Naco, Distrito Nacional'] } };

describe('respuesta por correo', () => {
  test('the options are the suggestions, then retry, skip and stop', () => {
    assert.deepEqual(buildOptions(info.choice).map(o => o.action), ['retry', 'retry', 'continue', 'stop']);
    assert.equal(buildOptions(null).length, 3);
  });

  test('only the first line the person wrote counts', () => {
    const options = buildOptions(info.choice);
    assert.equal(parseReply('1\n\n> 4. Detener el lote', options).answer, 'Naco, Distrito Nacional');
    assert.equal(parseReply('3.\nEnviado desde mi iPhone', options).action, 'continue');
    assert.equal(parseReply('detener', options).action, 'stop');
    assert.equal(parseReply('9', options), null);
    assert.equal(parseReply('> 1', options), null);
  });

  test('sends the error, waits for the reply and returns the choice', async () => {
    const sent = [];
    let polls = 0;
    const reply = await askByEmail(info, {
      env, pollMs: 5, timeoutMs: 1000,
      send: async (c, subject, text) => { sent.push(text); return { messageId: '<m1>' }; },
      find: async () => (++polls < 2 ? null : '1')
    });
    assert.deepEqual(reply, { action: 'retry', answer: 'Naco, Distrito Nacional' });
    assert.match(sent[0], /Error: sin dirección/);
    assert.match(sent[1], /Recibido/);
  });

  test('no reply in time, or an abort, gives null', async () => {
    const send = async () => ({ messageId: '<m2>' });
    assert.equal(await askByEmail(info, { env, send, find: async () => null, pollMs: 5, timeoutMs: 20 }), null);
    const abort = new AbortController();
    setTimeout(() => abort.abort(), 10);
    assert.equal(await askByEmail(info, { env, send, find: async () => null, pollMs: 5000, signal: abort.signal }), null);
  });

  test('off unless asked for', () => {
    assert.equal(repliesEnabled(env), false);
    assert.equal(repliesEnabled({ ...env, NOTIFY_REPLIES: 'true' }), true);
  });
});
