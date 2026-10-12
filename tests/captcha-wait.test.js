const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { waitForCaptchaCleared } = require('../src/browser/listings');

// A fake Chrome tab: blocked for the first `blockedTicks` waits, then free.
function fakePage({ blockedTicks, challengeText = null }) {
  let ticks = 0;
  const log = [];
  return {
    log,
    url: () => (challengeText || ticks >= blockedTicks ? 'https://vendedores.mercadolibre.com.do/publicaciones' : 'https://www.mercadolibre.com.do/gz/account-verification?go=x'),
    evaluate: async () => (challengeText ? ticks < blockedTicks : false),
    bringToFront: async () => { log.push('front'); },
    waitForTimeout: async () => { ticks++; await new Promise(r => setTimeout(r, 1)); }
  };
}

describe('captcha wait', () => {
  test('a page without a captcha returns at once and says nothing', async () => {
    const events = [];
    const waited = await waitForCaptchaCleared(fakePage({ blockedTicks: 0 }), { onCaptcha: e => events.push(e) });
    assert.equal(waited, false);
    assert.deepEqual(events, []);
  });

  test('asks the user, brings the tab forward and continues once it is solved in the same tab', async () => {
    const page = fakePage({ blockedTicks: 3 });
    const events = [];
    const waited = await waitForCaptchaCleared(page, { onCaptcha: e => events.push(e.state) });
    assert.equal(waited, true);
    assert.deepEqual(events, ['pending', 'solved']);
    assert.deepEqual(page.log, ['front']);
  });

  test('a captcha shown inside the page (no redirect) is detected and waited for', async () => {
    const events = [];
    await waitForCaptchaCleared(fakePage({ blockedTicks: 2, challengeText: true }), { onCaptcha: e => events.push(e.state) });
    assert.deepEqual(events, ['pending', 'solved']);
  });

  test('gives up with a clear message when it is never solved', async () => {
    await assert.rejects(
      waitForCaptchaCleared(fakePage({ blockedTicks: 1e9 }), { timeoutMs: 30 }),
      err => err.blocked === true && /captcha/i.test(err.message)
    );
  });

  test('the user pressing stop ends the wait', async () => {
    let n = 0;
    await assert.rejects(
      waitForCaptchaCleared(fakePage({ blockedTicks: 1e9 }), { shouldStop: () => ++n > 2 }),
      err => err.stopped === true
    );
  });
});
