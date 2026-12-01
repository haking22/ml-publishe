// The app is loaded with test settings and no real database: every case here is answered before a query is made.
process.env.SESSION_SECRET = 'test-session-secret-0123456789-0123456789';
process.env.DATABASE_URL = 'postgresql://nobody:nothing@127.0.0.1:1/none';
process.env.REGISTRATION_OPEN = 'false';
delete process.env.CORS_ORIGINS;
delete process.env.FORCE_HTTPS;

const { test, describe, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const express = require('express');
const { securityHeaders, csrfGuard, rateLimit, forceHttps } = require('../src/backend/security');
const { app } = require('../src/backend/server');
const auth = require('../src/backend/auth');
const db = require('../src/backend/db');

const PUBLIC = path.join(__dirname, '..', 'public');
const servers = [];

afterEach(async () => {
  mock.restoreAll();
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});

function listen(handler) {
  return new Promise(resolve => {
    const server = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(server));
    servers.push(server);
  });
}

// A small app with a catch-all answer, so each case sees only the middleware it installs.
function miniApp(...middlewares) {
  const mini = express();
  mini.set('trust proxy', 1);
  for (const middleware of middlewares) mini.use(middleware);
  mini.use((req, res) => res.json({ ok: true }));
  return listen(mini);
}

function call(server, { method = 'GET', url = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request({
      host: '127.0.0.1', port: server.address().port, path: url, method,
      headers: payload ? { 'content-type': 'application/json', ...headers } : headers
    }, res => {
      let text = '';
      res.on('data', chunk => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text) }));
    });
    req.on('error', reject);
    req.end(payload);
  });
}

// What a browser sends for a write from this same site.
const sameSite = server => ({ 'sec-fetch-site': 'same-origin', origin: `http://127.0.0.1:${server.address().port}` });

// Captures the security log lines (one JSON object each).
function captureLog() {
  const lines = [];
  mock.method(console, 'warn', line => lines.push(String(line)));
  return { lines, events: () => lines.map(line => { try { return JSON.parse(line); } catch { return {}; } }).filter(entry => entry.security) };
}

// The inline <script>/<style> hashes, worked out here on their own so they check the policy and not its code.
function inlineHashes(file, tag) {
  const html = fs.readFileSync(path.join(PUBLIC, file), 'utf8');
  return [...html.matchAll(new RegExp(`<${tag}(?![^>]*\\bsrc\\s*=)[^>]*>([\\s\\S]*?)</${tag}>`, 'gi'))]
    .map(m => `'sha256-${crypto.createHash('sha256').update(m[1]).digest('base64')}'`);
}

describe('security headers', () => {
  test('every response carries the baseline headers', async () => {
    const res = await call(await miniApp(securityHeaders()), { url: '/anything' });
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.headers['x-frame-options'], 'DENY');
    assert.equal(res.headers['referrer-policy'], 'no-referrer');
    assert.match(res.headers['permissions-policy'], /camera=\(\)/);
    assert.equal(res.headers['cross-origin-opener-policy'], 'same-origin-allow-popups');
  });

  test('the content policy forbids plugins, framing and forms sent elsewhere, and allows no unsafe script', async () => {
    const policy = (await call(await miniApp(securityHeaders()), { url: '/anything' })).headers['content-security-policy'];
    for (const rule of ["default-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'"]) {
      assert.ok(policy.includes(rule), rule);
    }
    assert.ok(!policy.includes('unsafe-inline') && !policy.includes('unsafe-eval'));
  });

  test('each page is allowed exactly its own inline script and style, and nothing else', async () => {
    const server = await miniApp(securityHeaders());
    for (const [url, file] of [['/', 'index.html'], ['/index.html', 'index.html'], ['/login.html', 'login.html']]) {
      const scripts = inlineHashes(file, 'script');
      assert.ok(scripts.length >= 1, `${file} has an inline script`);
      const policy = (await call(server, { url })).headers['content-security-policy'];
      const scriptSrc = policy.split('; ').find(part => part.startsWith('script-src'));
      assert.deepEqual(scriptSrc.split(' ').slice(1), ["'self'", ...scripts], url);
      const styleSrc = policy.split('; ').find(part => part.startsWith('style-src'));
      assert.deepEqual(styleSrc.split(' ').slice(1), ["'self'", ...inlineHashes(file, 'style'), 'https://fonts.googleapis.com'], url);
    }
  });

  test('a page without inline code gets no inline allowance', async () => {
    const policy = (await call(await miniApp(securityHeaders()), { url: '/legal/terminos.html' })).headers['content-security-policy'];
    assert.equal(policy.split('; ').find(part => part.startsWith('script-src')), "script-src 'self'");
  });

  test('Strict-Transport-Security is sent only over https', async () => {
    const server = await miniApp(securityHeaders());
    assert.equal((await call(server)).headers['strict-transport-security'], undefined);
    assert.match((await call(server, { headers: { 'x-forwarded-proto': 'https' } })).headers['strict-transport-security'], /max-age=31536000/);
  });

  test('API answers are never cached', async () => {
    const server = await miniApp(securityHeaders());
    assert.equal((await call(server, { url: '/api/session' })).headers['cache-control'], 'no-store');
    assert.equal((await call(server, { url: '/login.html' })).headers['cache-control'], undefined);
  });
});

describe('writes from another site', () => {
  const origin = 'https://app.example.com';

  test('a cross-site POST from a browser is rejected and logged', async () => {
    const log = captureLog();
    const res = await call(await miniApp(csrfGuard([origin])), {
      method: 'POST', url: '/api/logout', headers: { 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' }
    });
    assert.equal(res.status, 403);
    assert.match(res.json().error, /otro sitio/);
    assert.equal(log.events()[0].security, 'cross_site_blocked');
  });

  test('a write from this same site goes through', async () => {
    const server = await miniApp(csrfGuard([]));
    assert.equal((await call(server, { method: 'POST', headers: sameSite(server) })).status, 200);
  });

  test('a same-origin write goes through even when a proxy changed the host', async () => {
    const res = await call(await miniApp(csrfGuard([])), {
      method: 'POST', headers: { 'sec-fetch-site': 'same-origin', origin: 'https://public.example.com' }
    });
    assert.equal(res.status, 200);
  });

  test('an origin listed in CORS_ORIGINS may write', async () => {
    const res = await call(await miniApp(csrfGuard([origin])), { method: 'POST', headers: { 'sec-fetch-site': 'cross-site', origin } });
    assert.equal(res.status, 200);
  });

  test('another site on the same domain is still another origin', async () => {
    const res = await call(await miniApp(csrfGuard([])), { method: 'POST', headers: { 'sec-fetch-site': 'same-site', origin: 'https://blog.example.com' } });
    assert.equal(res.status, 403);
  });

  test('without Sec-Fetch-Site the Origin is compared with the host', async () => {
    const server = await miniApp(csrfGuard([]));
    assert.equal((await call(server, { method: 'POST', headers: { origin: 'https://evil.example' } })).status, 403);
    assert.equal((await call(server, { method: 'POST', headers: { origin: `http://127.0.0.1:${server.address().port}` } })).status, 200);
  });

  test('a script or curl, which sends neither header, is not blocked', async () => {
    assert.equal((await call(await miniApp(csrfGuard([])), { method: 'POST' })).status, 200);
  });

  test('reading is never blocked', async () => {
    const res = await call(await miniApp(csrfGuard([])), { headers: { 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' } });
    assert.equal(res.status, 200);
  });
});

describe('request limits', () => {
  test('allows the limit, then answers 429 with Retry-After', async () => {
    const server = await miniApp(rateLimit({ windowMs: 60_000, max: 3, message: 'Calma.' }));
    for (let i = 0; i < 3; i++) assert.equal((await call(server)).status, 200);
    const res = await call(server);
    assert.equal(res.status, 429);
    assert.equal(res.json().error, 'Calma.');
    assert.ok(Number(res.headers['retry-after']) > 0);
  });

  test('counts each client apart', async () => {
    const server = await miniApp(rateLimit({ windowMs: 60_000, max: 1, key: req => req.headers['x-client'] }));
    assert.equal((await call(server, { headers: { 'x-client': 'a' } })).status, 200);
    assert.equal((await call(server, { headers: { 'x-client': 'a' } })).status, 429);
    assert.equal((await call(server, { headers: { 'x-client': 'b' } })).status, 200);
  });

  test('a new window starts when the time is up', async () => {
    const server = await miniApp(rateLimit({ windowMs: 60, max: 1 }));
    assert.equal((await call(server)).status, 200);
    assert.equal((await call(server)).status, 429);
    await new Promise(resolve => setTimeout(resolve, 90));
    assert.equal((await call(server)).status, 200);
  });

  test('logs once per window, not once per rejected request', async () => {
    const log = captureLog();
    const server = await miniApp(rateLimit({ windowMs: 60_000, max: 2, event: 'flood' }));
    for (let i = 0; i < 6; i++) await call(server);
    assert.equal(log.events().filter(entry => entry.security === 'flood').length, 1);
  });

  test('RATE_LIMITS=off turns the limits off, for tests that sign in many users', async () => {
    const server = await miniApp(rateLimit({ windowMs: 60_000, max: 1 }));
    process.env.RATE_LIMITS = 'off';
    try {
      for (let i = 0; i < 4; i++) assert.equal((await call(server)).status, 200);
    } finally {
      delete process.env.RATE_LIMITS;
    }
    assert.equal((await call(server)).status, 200);
    assert.equal((await call(server)).status, 429);
  });
});

describe('https redirect', () => {
  test('sends plain http to https, keeping the path and the method', async () => {
    const res = await call(await miniApp(forceHttps(true)), { method: 'POST', url: '/api/x?a=1' });
    assert.equal(res.status, 308);
    assert.match(res.headers.location, /^https:\/\/127\.0\.0\.1:\d+\/api\/x\?a=1$/);
  });

  test('leaves alone what already came over https, and /healthz', async () => {
    const server = await miniApp(forceHttps(true));
    assert.equal((await call(server, { headers: { 'x-forwarded-proto': 'https' } })).status, 200);
    assert.equal((await call(server, { url: '/healthz' })).status, 200);
  });

  test('does nothing unless it is turned on', async () => {
    assert.equal((await call(await miniApp(forceHttps(false)))).status, 200);
  });
});

describe('the app, wired together', () => {
  const home = () => listen(app);

  test('the login page is public and carries its content policy', async () => {
    const res = await call(await home(), { url: '/login.html' });
    assert.equal(res.status, 200);
    assert.ok(res.headers['content-security-policy'].includes(inlineHashes('login.html', 'script')[0]));
    assert.equal(res.headers['x-powered-by'], undefined);
  });

  test('a cross-site POST to the login is rejected before any query is made', async () => {
    mock.method(console, 'warn', () => {});
    const query = mock.method(db, 'query', async () => { throw new Error('the database must not be reached'); });
    const res = await call(await home(), {
      method: 'POST', url: '/api/login', body: { user: 'maria', password: 'x' },
      headers: { 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' }
    });
    assert.equal(res.status, 403);
    assert.equal(query.mock.callCount(), 0);
  });

  test('sign-up can be closed, and is limited per address when open to the world', async () => {
    mock.method(console, 'warn', () => {});
    const server = await home();
    const post = () => call(server, { method: 'POST', url: '/api/register', body: { user: 'nueva', password: 'una-clave-larga-1' }, headers: sameSite(server) });
    const first = await post();
    assert.equal(first.status, 403);
    assert.match(first.json().error, /cerrado/);
    for (let i = 1; i < 10; i++) assert.equal((await post()).status, 403);
    assert.equal((await post()).status, 429);
  });

  test('a phone number that is not a phone number is refused', async () => {
    const server = await home();
    const res = await call(server, {
      method: 'POST', url: '/api/profile', body: { phone: '<script>alert(1)</script>', whatsapp: '' },
      headers: { ...sameSite(server), cookie: `mlp_session=${auth.createToken(1)}` }
    });
    assert.equal(res.status, 400);
    assert.match(res.json().error, /Teléfono y WhatsApp/);
  });

  test('the login is limited per address', async () => {
    mock.method(console, 'warn', () => {});
    mock.method(console, 'error', () => {});
    mock.method(db, 'query', async () => ({ rows: [] }));
    const server = await home();
    const post = () => call(server, { method: 'POST', url: '/api/login', body: { user: 'quien', password: 'mala-clave' }, headers: sameSite(server) });
    let last;
    for (let i = 0; i < 31; i++) last = await post();
    assert.equal(last.status, 429);
    assert.match(last.json().error, /Demasiados intentos/);
  });
});

describe('failed logins are logged without the secret', () => {
  const fakeReq = { ip: '203.0.113.9', path: '/api/login', headers: {}, socket: {}, get: () => 'test-agent' };

  test('a wrong password is logged with the username, the address and the attempt number', async () => {
    const log = captureLog();
    mock.method(db, 'query', async () => ({ rows: [] }));
    await auth.login(fakeReq, 'maria.log', 'correct-horse-battery');
    const [entry] = log.events();
    assert.deepEqual([entry.security, entry.user, entry.ip, entry.attempts], ['login_failed', 'maria.log', '203.0.113.9', 1]);
    assert.ok(!log.lines.join('\n').includes('correct-horse-battery'));
  });

  test('a password typed in the username box is not written to the log', async () => {
    const log = captureLog();
    mock.method(db, 'query', async () => ({ rows: [] }));
    await auth.login(fakeReq, 'Esta Es Mi Clave Secreta 2026!', 'otra');
    assert.equal(log.events()[0].user, '(formato inválido)');
    assert.ok(!log.lines.join('\n').includes('Clave Secreta'));
  });

  test('the lockout after five failures is logged too', async () => {
    const log = captureLog();
    mock.method(db, 'query', async () => ({ rows: [] }));
    for (let i = 0; i < 6; i++) await auth.login(fakeReq, 'bloqueada.log', 'mala');
    assert.deepEqual(log.events().map(entry => entry.security), ['login_failed', 'login_failed', 'login_failed', 'login_failed', 'login_failed', 'login_locked']);
  });
});
