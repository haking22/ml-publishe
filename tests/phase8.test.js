/**
 * Test suite for the Express app, run against a real PostgreSQL (embedded-postgres,
 * no external server needed).
 *
 *   npm test
 */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const { startTestPg } = require('./helpers/pg');

// Set the environment before the app modules load.
const PG_PORT = 50000 + Math.floor(Math.random() * 5000);
const SESSION_SECRET = 'test-session-secret-0123456789abcdef0123';
process.env.DATABASE_URL = `postgresql://postgres:test@localhost:${PG_PORT}/mlpub_test`;
process.env.NODE_ENV = 'test';
process.env.SESSION_SECRET = SESSION_SECRET;
process.env.CORS_ORIGINS = 'https://app.example.com, https://other.example.com/';
// This suite signs in dozens of users from one address: the sign-in limits (tested in security.test.js) would answer 429.
process.env.RATE_LIMITS = 'off';

let pg, server, base;
let auth, db, registry;

async function http(method, url, { body, cookie, headers = {}, redirect = 'manual', raw } = {}) {
  const res = await fetch(base + url, {
    method,
    redirect,
    headers: { ...(body !== undefined || raw ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
    body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  let json = null;
  const type = res.headers.get('content-type') || '';
  if (type.includes('json')) json = await res.json().catch(() => null);
  else await res.arrayBuffer();
  return { status: res.status, json, headers: res.headers };
}

let userSeq = 0;
async function makeUser(password = 'correct-horse-battery') {
  const username = `user${++userSeq}_${crypto.randomBytes(3).toString('hex')}`;
  const created = await auth.createUser(username, password, '8095550000');
  assert.ok(created.ok, 'createUser should succeed');
  const login = await http('POST', '/api/login', { body: { user: username, password } });
  assert.equal(login.status, 200);
  const cookie = login.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  return { id: created.userId, username, password, cookie };
}

before(async () => {
  pg = await startTestPg({ port: PG_PORT });
  db = require('../src/backend/db');
  auth = require('../src/backend/auth');
  registry = require('../src/backend/registry');
  const { app } = require('../src/backend/server');
  server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise(r => server.close(r));
  await db.end();
  await pg.stop();
});

describe('Auth', () => {
  test('healthz is public', async () => {
    const r = await http('GET', '/healthz');
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { ok: true });
  });

  test('API requires login (401) and pages redirect to login', async () => {
    for (const p of ['/api/session', '/api/profile', '/api/inventory', '/api/ml/batch']) {
      assert.equal((await http('GET', p)).status, 401, p);
    }
    const page = await http('GET', '/index.html');
    assert.equal(page.status, 302);
    assert.equal(page.headers.get('location'), '/login.html');
  });

  test('login success sets HttpOnly SameSite cookie and session works', async () => {
    const u = await makeUser();
    const login = await http('POST', '/api/login', { body: { user: u.username.toUpperCase(), password: u.password } });
    assert.equal(login.status, 200, 'username is case-insensitive');
    const setCookie = login.headers.getSetCookie()[0];
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Lax/);
    const s = await http('GET', '/api/session', { cookie: u.cookie });
    assert.equal(s.status, 200);
    assert.equal(s.json.user, u.username);
  });

  test('cookie is Secure behind an https proxy', async () => {
    const u = await makeUser();
    const r = await http('POST', '/api/login', { body: { user: u.username, password: u.password }, headers: { 'X-Forwarded-Proto': 'https' } });
    assert.match(r.headers.getSetCookie()[0], /Secure/);
  });

  test('wrong password and unknown user give the same generic 401', async () => {
    const u = await makeUser();
    const bad = await http('POST', '/api/login', { body: { user: u.username, password: 'nope-nope-nope' } });
    const unknown = await http('POST', '/api/login', { body: { user: 'ghost_user_xyz', password: 'whatever-long' } });
    assert.equal(bad.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(bad.json.error, unknown.json.error);
  });

  test('empty / missing / non-string credentials do not crash', async () => {
    for (const body of [{}, { user: '', password: '' }, { user: { $ne: 1 }, password: [1] }]) {
      const r = await http('POST', '/api/login', { body });
      assert.equal(r.status, 401);
    }
  });

  test('SQL injection in username is inert', async () => {
    const r = await http('POST', '/api/login', { body: { user: "' OR '1'='1' --", password: 'x'.repeat(12) } });
    assert.equal(r.status, 401);
  });

  test('lockout after 5 failures returns 429, even with the right password', async () => {
    const u = await makeUser();
    for (let i = 0; i < 5; i++) {
      assert.equal((await http('POST', '/api/login', { body: { user: u.username, password: 'wrong-wrong-1' } })).status, 401);
    }
    const locked = await http('POST', '/api/login', { body: { user: u.username, password: u.password } });
    assert.equal(locked.status, 429);
  });

  test('tampered, malformed and expired tokens are rejected', async () => {
    const u = await makeUser();
    const token = u.cookie.split('=')[1];
    const [payload, mac] = token.split('.');
    const forgedPayload = Buffer.from(JSON.stringify({ id: 999999, exp: Date.now() + 1e6 })).toString('base64url');
    const sign = d => crypto.createHmac('sha256', SESSION_SECRET).update(d).digest('base64url');
    const expired = Buffer.from(JSON.stringify({ id: u.id, exp: Date.now() - 1000 })).toString('base64url');
    const cases = [
      `${forgedPayload}.${mac}`, // payload swapped, old signature
      `${payload}.${mac.slice(0, -2)}AA`, // corrupted signature
      'garbage', '', `${expired}.${sign(expired)}`, // validly signed but expired
    ];
    for (const t of cases) {
      const r = await http('GET', '/api/session', { cookie: `mlp_session=${t}` });
      assert.equal(r.status, 401, `token ${t.slice(0, 20)}`);
    }
  });

  test('password hashing: roundtrip, unique salts, malformed stored values', () => {
    const h1 = auth.hashPassword('secret-password'), h2 = auth.hashPassword('secret-password');
    assert.notEqual(h1, h2);
    assert.ok(auth.verifyPassword('secret-password', h1));
    assert.ok(!auth.verifyPassword('Secret-password', h1));
    for (const bad of [null, undefined, '', 'scrypt:abc', 'bcrypt:a:b', 'scrypt::']) assert.ok(!auth.verifyPassword('x', bad));
  });

  test('duplicate username is rejected', async () => {
    const u = await makeUser();
    const again = await auth.createUser(u.username.toUpperCase(), 'another-password');
    assert.equal(again.ok, false);
    assert.match(again.error, /existe/);
  });

  test('profile saves phone and whatsapp', async () => {
    const u = await makeUser();
    const save = await http('POST', '/api/profile', { cookie: u.cookie, body: { phone: '8091112222', whatsapp: '8093334444' } });
    assert.equal(save.status, 200);
    const get = await http('GET', '/api/profile', { cookie: u.cookie });
    assert.deepEqual(get.json, { phone: '8091112222', whatsapp: '8093334444', video: '' });
  });

  test('profile saves a YouTube video link and rejects other links', async () => {
    const u = await makeUser();
    const link = 'https://www.youtube.com/watch?v=abc123';
    const save = await http('POST', '/api/profile', { cookie: u.cookie, body: { phone: '8091112222', whatsapp: '8093334444', video: link } });
    assert.equal(save.status, 200);
    assert.equal((await http('GET', '/api/profile', { cookie: u.cookie })).json.video, link);
    const bad = await http('POST', '/api/profile', { cookie: u.cookie, body: { phone: '8091112222', whatsapp: '8093334444', video: 'https://example.com/video.mp4' } });
    assert.equal(bad.status, 400);
    assert.match(bad.json.error, /YouTube o Matterport/);
  });

  test('logout clears the cookie', async () => {
    const r = await http('POST', '/api/logout', {});
    assert.equal(r.status, 200);
    assert.match(r.headers.getSetCookie()[0], /Max-Age=0/);
  });

  test('malformed JSON body returns 400, not 500', async () => {
    const r = await http('POST', '/api/login', { raw: '{"user": ' });
    assert.equal(r.status, 400);
  });
});

describe('Inventory', () => {
  test('inventory is isolated per user', async () => {
    const a = await makeUser(), b = await makeUser();
    await registry.markPublished(a.id, 'A1', 'Casa A', 'https://s/a', 'https://m/a', 'MA');
    await registry.markPublished(b.id, 'B1', 'Casa B', 'https://s/b', 'https://m/b', 'MB');
    const ra = await http('GET', '/api/inventory', { cookie: a.cookie });
    const rb = await http('GET', '/api/inventory', { cookie: b.cookie });
    assert.deepEqual(ra.json.items.map(i => i.id), ['A1']);
    assert.deepEqual(rb.json.items.map(i => i.id), ['B1']);
    assert.equal((await http('GET', '/api/inventory')).status, 401);
  });

  test('markPublished is an upsert and republishing restores a soft-deleted item', async () => {
    const u = await makeUser();
    await registry.markPublished(u.id, 'P1', 'v1', 'https://s', 'https://m/1', 'M1');
    await registry.markPublished(u.id, 'P1', 'v2', 'https://s', 'https://m/2', 'M2');
    let inv = await registry.getUserInventory(u.id);
    assert.equal(inv.length, 1);
    assert.equal(inv[0].title, 'v2');
    await db.query("UPDATE inventory SET deleted_at = NOW() WHERE user_id = $1", [u.id]);
    assert.ok(!(await registry.isPublishedByUser('P1', u.id)));
    await registry.markPublished(u.id, 'P1', 'v3', 'https://s', 'https://m/3', 'M3');
    assert.ok(await registry.isPublishedByUser('P1', u.id));
  });

  test('empty inventory returns an empty list', async () => {
    const u = await makeUser();
    assert.deepEqual((await http('GET', '/api/inventory', { cookie: u.cookie })).json.items, []);
  });
});

describe('Server configuration', () => {
  test('CORS: allowed origin gets credentialed headers (trailing slash/space in config tolerated)', async () => {
    for (const origin of ['https://app.example.com', 'https://other.example.com']) {
      const r = await http('GET', '/healthz', { headers: { Origin: origin } });
      assert.equal(r.headers.get('access-control-allow-origin'), origin);
      assert.equal(r.headers.get('access-control-allow-credentials'), 'true');
      assert.equal(r.headers.get('vary'), 'Origin');
    }
  });

  test('CORS: unknown origin gets no CORS headers and never a wildcard', async () => {
    const r = await http('GET', '/healthz', { headers: { Origin: 'https://evil.example.net' } });
    assert.equal(r.headers.get('access-control-allow-origin'), null);
    assert.equal(r.headers.get('access-control-allow-credentials'), null);
  });

  test('CORS: preflight 204 for allowed, 403 for unknown; no Origin is untouched', async () => {
    const pre = (origin) => http('OPTIONS', '/api/inventory', { headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' } });
    const ok = await pre('https://app.example.com');
    assert.equal(ok.status, 204);
    assert.match(ok.headers.get('access-control-allow-methods'), /POST/);
    assert.equal((await pre('https://evil.example.net')).status, 403);
    assert.equal((await http('GET', '/healthz')).headers.get('access-control-allow-origin'), null);
  });

  test('CORS: auth is still enforced for allowed origins', async () => {
    const r = await http('GET', '/api/session', { headers: { Origin: 'https://app.example.com' } });
    assert.equal(r.status, 401);
  });

  test('server binds to 0.0.0.0 by default (reachable on a non-loopback address)', async (t) => {
    const lan = Object.values(os.networkInterfaces()).flat().find(i => i && i.family === 'IPv4' && !i.internal);
    if (!lan) return t.skip('no non-loopback interface');
    const port = 39000 + Math.floor(Math.random() * 500);
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'src', 'backend', 'server.js')], {
      env: { ...process.env, PORT: String(port), HOST: '' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    try {
      let reachable = false;
      for (let i = 0; i < 60 && !reachable; i++) {
        await new Promise(r => setTimeout(r, 250));
        reachable = await fetch(`http://${lan.address}:${port}/healthz`).then(r => r.ok, () => false);
      }
      assert.ok(reachable, `server should answer on ${lan.address}:${port}`);
    } finally {
      child.kill('SIGTERM');
    }
  });

  test('HOST=127.0.0.1 keeps the server loopback-only', async (t) => {
    const lan = Object.values(os.networkInterfaces()).flat().find(i => i && i.family === 'IPv4' && !i.internal);
    if (!lan) return t.skip('no non-loopback interface');
    const port = 39500 + Math.floor(Math.random() * 500);
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'src', 'backend', 'server.js')], {
      env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    try {
      let local = false;
      for (let i = 0; i < 60 && !local; i++) {
        await new Promise(r => setTimeout(r, 250));
        local = await fetch(`http://127.0.0.1:${port}/healthz`).then(r => r.ok, () => false);
      }
      assert.ok(local, 'loopback reachable');
      const remote = await fetch(`http://${lan.address}:${port}/healthz`).then(r => r.ok, () => false);
      assert.equal(remote, false);
    } finally {
      child.kill('SIGTERM');
    }
  });
});

describe('Listing lifecycle', () => {
  const realFetch = global.fetch;
  let plusvalStatus = 200;
  before(() => {
    // Plusval is simulated; requests to the test server and everything else go through.
    global.fetch = (url, opts) => String(url).includes('plusval.com.do')
      ? Promise.resolve(plusvalStatus === 200 ? new Response('<html><h1>Apartamento en Naco</h1></html>', { status: 200 }) : new Response('', { status: plusvalStatus }))
      : realFetch(url, opts);
  });
  after(() => { global.fetch = realFetch; });

  const ML_URL = 'https://apartamento.mercadolibre.com.do/MRD-760757266-apartamentos-en-los-restauradores-_JM';
  async function publish(user, id, mlUrl = ML_URL) {
    await registry.markPublished(user.id, id, `Propiedad ${id}`, `https://plusval.com.do/propiedad/${id}`, mlUrl);
  }
  const ageDays = (user, id, days) => db.query(
    "UPDATE inventory SET published_at = NOW() - ($3 || ' days')::interval WHERE user_id = $1 AND property_id = $2", [user.id, id, String(days)]);

  test('a property is due for validation 30 days after publication, not before', async () => {
    const u = await makeUser();
    await publish(u, '9001'); await publish(u, '9002');
    await ageDays(u, '9001', 31); await ageDays(u, '9002', 10);
    const due = (await registry.getDueForValidation(30)).filter(r => r.user_id === u.id).map(r => r.property_id);
    assert.deepEqual(due, ['9001']);
  });

  test('validating resets the clock for another 30 days', async () => {
    const u = await makeUser();
    await publish(u, '9101'); await ageDays(u, '9101', 45);
    assert.equal((await registry.getDueForValidation(30)).some(r => r.user_id === u.id), true);
    await registry.markValidation(u.id, '9101', 'available');
    assert.equal((await registry.getDueForValidation(30)).some(r => r.user_id === u.id), false);
    assert.equal((await registry.getItem(u.id, '9101')).plusval_status, 'available');
  });

  test('closing removes the property from the inventory and republishing restores it clean', async () => {
    const u = await makeUser();
    await publish(u, '9201');
    await registry.markValidation(u.id, '9201', 'unavailable');
    await registry.markPaused(u.id, '9201');
    await registry.markClosed(u.id, '9201');
    assert.equal((await registry.getUserInventory(u.id)).length, 0);
    assert.equal(await registry.isPublishedByUser('9201', u.id), false);
    await publish(u, '9201');
    const row = await registry.getItem(u.id, '9201');
    assert.equal(row.paused_at, null);
    assert.equal(row.ml_closed_at, null);
    assert.equal(row.plusval_status, null);
  });

  test('reactivating clears the pause and leaves the row in the inventory', async () => {
    const u = await makeUser();
    await publish(u, '9301');
    await registry.markPaused(u.id, '9301');
    assert.ok((await registry.getItem(u.id, '9301')).paused_at);
    await registry.markReactivated(u.id, '9301');
    const row = await registry.getItem(u.id, '9301');
    assert.equal(row.paused_at, null);
    assert.equal(row.ml_closed_at, null);
    assert.equal((await registry.getUserInventory(u.id)).length, 1);
  });

  test('pause, delete and reactivate require login', async () => {
    assert.equal((await http('POST', '/api/listings/pause', { body: { propertyId: '1' } })).status, 401);
    assert.equal((await http('POST', '/api/listings/delete', { body: { propertyId: '1' } })).status, 401);
    assert.equal((await http('POST', '/api/listings/reactivate', { body: { propertyId: '1' } })).status, 401);
    assert.equal((await http('POST', '/api/listings/reactivate-all')).status, 401);
  });

  test('pause: unknown property is 404', async () => {
    const u = await makeUser();
    await http('POST', '/api/legal/accept', { cookie: u.cookie, body: { version: '1.0', accepted: true } });
    const res = await http('POST', '/api/listings/pause', { cookie: u.cookie, body: { propertyId: '424242' } });
    assert.equal(res.status, 404);
  });

  test('pause: a property still listed on Plusval is never touched', async () => {
    const u = await makeUser();
    await http('POST', '/api/legal/accept', { cookie: u.cookie, body: { version: '1.0', accepted: true } });
    await publish(u, '9301');
    plusvalStatus = 200;
    const res = await http('POST', '/api/listings/pause', { cookie: u.cookie, body: { propertyId: '9301' } });
    assert.equal(res.status, 409);
    assert.match(res.json.error, /sigue disponible/);
    const row = await registry.getItem(u.id, '9301');
    assert.equal(row.paused_at, null);
    assert.equal(row.plusval_status, 'available');
  });

  test('pause: an unreachable Plusval is not treated as "gone"', async () => {
    const u = await makeUser();
    await http('POST', '/api/legal/accept', { cookie: u.cookie, body: { version: '1.0', accepted: true } });
    await publish(u, '9302');
    plusvalStatus = 500;
    const res = await http('POST', '/api/listings/pause', { cookie: u.cookie, body: { propertyId: '9302' } });
    plusvalStatus = 200;
    assert.equal(res.status, 409);
    assert.equal((await registry.getItem(u.id, '9302')).plusval_status, 'unknown');
  });

  test('delete: needs the listing paused first', async () => {
    const u = await makeUser();
    await http('POST', '/api/legal/accept', { cookie: u.cookie, body: { version: '1.0', accepted: true } });
    await publish(u, '9303');
    plusvalStatus = 404;
    const res = await http('POST', '/api/listings/delete', { cookie: u.cookie, body: { propertyId: '9303' } });
    plusvalStatus = 200;
    assert.equal(res.status, 409);
    assert.match(res.json.error, /pausar/);
    assert.equal((await registry.getUserInventory(u.id)).length, 1);
  });

  test('a listing without its Mercado Libre code cannot be acted on', async () => {
    const u = await makeUser();
    await http('POST', '/api/legal/accept', { cookie: u.cookie, body: { version: '1.0', accepted: true } });
    await publish(u, '9304', null);
    plusvalStatus = 404;
    const res = await http('POST', '/api/listings/pause', { cookie: u.cookie, body: { propertyId: '9304' } });
    plusvalStatus = 200;
    assert.equal(res.status, 422);
  });

  test('validation saves each result on the property', async () => {
    const u = await makeUser();
    await publish(u, '9401');
    plusvalStatus = 404;
    const res = await fetch(`${base}/api/inventory/validate`, { method: 'POST', headers: { Cookie: u.cookie, 'Content-Type': 'application/json' }, body: '{}' });
    plusvalStatus = 200;
    const events = (await res.text()).trim().split('\n').map(l => JSON.parse(l));
    assert.equal(events.at(-1).unavailable, 1);
    const row = await registry.getItem(u.id, '9401');
    assert.equal(row.plusval_status, 'unavailable');
    assert.ok(row.last_validated_at);
  });
});
