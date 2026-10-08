/**
 * Phase 8 production test suite.
 *
 * Runs the real Express app against a real PostgreSQL (embedded-postgres, no
 * external server needed). Mercado Libre HTTP calls and the plusval scraper
 * are replaced with in-process fakes; nothing leaves the machine.
 *
 *   npm test
 */
const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const { startTestPg } = require('./helpers/pg');

// ---- environment must be set before the app modules are loaded ----
const PG_PORT = 50000 + Math.floor(Math.random() * 5000);
const SESSION_SECRET = 'test-session-secret-0123456789abcdef0123';
process.env.DATABASE_URL = `postgresql://postgres:test@localhost:${PG_PORT}/mlpub_test`;
process.env.NODE_ENV = 'test';
process.env.SESSION_SECRET = SESSION_SECRET;
process.env.ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64');
process.env.ML_CLIENT_ID = 'test-client-id';
process.env.ML_CLIENT_SECRET = 'test-client-secret';
process.env.ML_REDIRECT_URI = 'http://localhost/api/auth/callback';
process.env.CORS_ORIGINS = 'https://app.example.com, https://other.example.com/';

let pg, server, base;
let auth, db, registry, ml, scraper, jobs, sync, cryptoSvc, migrator, syncLocal;

// ---- helpers ----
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

async function connectMl(userId, { expiresInSec = 21600, refresh = 'refresh-1' } = {}) {
  await auth.saveMlAccount(userId, 'ML123', 'access-1', refresh, expiresInSec);
}

function patch(obj, name, fn) {
  const original = obj[name];
  obj[name] = fn;
  return () => { obj[name] = original; };
}

const iso = ms => new Date(ms).toISOString();
const T0 = Date.now() - 3600_000; // one hour ago
const item = (id, over = {}) => ({
  propertyId: String(id), title: `Prop ${id}`, sourceUrl: `https://plusval.com.do/propiedad/${id}`,
  mlUrl: `https://inmueble.mercadolibre.com.do/MRD-${id}`, publishedAt: iso(T0), updatedAt: iso(T0), ...over,
});

before(async () => {
  pg = await startTestPg({ port: PG_PORT });
  db = require('../src/backend/db');
  auth = require('../src/backend/auth');
  registry = require('../src/backend/registry');
  ml = require('../src/backend/services/mercado-libre');
  scraper = require('../src/backend/services/scraper');
  jobs = require('../src/backend/services/job-processor');
  sync = require('../src/backend/services/sync');
  cryptoSvc = require('../src/backend/crypto');
  migrator = require('../scripts/db/migrate-from-json');
  syncLocal = require('../scripts/sync-local');
  const { app } = require('../src/backend/server');
  server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise(r => server.close(r));
  await db.end();
  await pg.stop();
});

// =====================================================================
describe('Auth', () => {
  test('healthz is public', async () => {
    const r = await http('GET', '/healthz');
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { ok: true });
  });

  test('API requires login (401) and pages redirect to login', async () => {
    for (const p of ['/api/session', '/api/profile', '/api/inventory', '/api/ml/status']) {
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
    assert.deepEqual(get.json, { phone: '8091112222', whatsapp: '8093334444' });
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

// =====================================================================
describe('OAuth (Mercado Libre)', () => {
  let restore = [];
  beforeEach(() => { restore.forEach(f => f()); restore = []; });

  const mockMl = (tokenResp, userInfo = { id: 987654 }) => {
    restore.push(patch(ml, 'exchangeCodeForToken', async code => { if (code === 'boom') throw new Error('ML down'); return tokenResp; }));
    restore.push(patch(ml, 'getUserInfo', async () => userInfo));
  };
  const stateOf = async cookie => {
    const r = await http('GET', '/api/auth/start', { cookie });
    return { r, state: r.json?.authUrl ? new URL(r.json.authUrl).searchParams.get('state') : null };
  };

  test('start requires login', async () => {
    assert.equal((await http('GET', '/api/auth/start')).status, 401);
  });

  test('start builds an auth URL with client id and a signed state bound to the user', async () => {
    const u = await makeUser();
    const { r, state } = await stateOf(u.cookie);
    assert.equal(r.status, 200);
    const url = new URL(r.json.authUrl);
    assert.equal(url.hostname, 'auth.mercadolibre.com.do');
    assert.equal(url.searchParams.get('client_id'), 'test-client-id');
    assert.equal(auth.readToken(state), u.id);
  });

  test('callback stores encrypted tokens and status reports connected', async () => {
    mockMl({ access_token: 'AT-secret', refresh_token: 'RT-secret', expires_in: 21600 });
    const u = await makeUser();
    const { state } = await stateOf(u.cookie);
    const cb = await http('GET', `/api/auth/callback?code=abc&state=${encodeURIComponent(state)}`, { cookie: u.cookie });
    assert.equal(cb.status, 302);
    assert.equal(cb.headers.get('location'), '/?ml_connected=true');

    const row = (await db.query('SELECT * FROM ml_accounts WHERE user_id = $1', [u.id])).rows[0];
    assert.ok(row, 'account saved');
    assert.ok(!row.access_token_encrypted.includes('AT-secret'), 'access token not stored in plaintext');
    assert.ok(!row.refresh_token_encrypted.includes('RT-secret'), 'refresh token not stored in plaintext');
    const acc = await auth.getMlAccount(u.id);
    assert.equal(acc.accessToken, 'AT-secret');
    assert.equal(acc.refreshToken, 'RT-secret');

    const status = await http('GET', '/api/ml/status', { cookie: u.cookie });
    assert.deepEqual(status.json, { connected: true, userId: '987654' });
  });

  test('status is not connected for a user without an account', async () => {
    const u = await makeUser();
    assert.equal((await http('GET', '/api/ml/status', { cookie: u.cookie })).json.connected, false);
  });

  test('forged state (raw user id) is rejected and nothing is saved', async () => {
    mockMl({ access_token: 'x', refresh_token: 'y', expires_in: 100 });
    const victim = await makeUser();
    const attacker = await makeUser();
    const cb = await http('GET', `/api/auth/callback?code=abc&state=${victim.id}`, { cookie: attacker.cookie });
    assert.equal(cb.headers.get('location'), '/?error=invalid_callback');
    assert.equal((await db.query('SELECT 1 FROM ml_accounts WHERE user_id = $1', [victim.id])).rowCount, 0);
  });

  test("another user's valid state cannot be replayed from a different session", async () => {
    mockMl({ access_token: 'x', refresh_token: 'y', expires_in: 100 });
    const a = await makeUser(), b = await makeUser();
    const { state } = await stateOf(a.cookie);
    const cb = await http('GET', `/api/auth/callback?code=abc&state=${encodeURIComponent(state)}`, { cookie: b.cookie });
    assert.equal(cb.headers.get('location'), '/?error=invalid_callback');
  });

  test('callback edge cases: ML error param, missing code, exchange failure', async () => {
    const u = await makeUser();
    const { state } = await stateOf(u.cookie);
    const enc = encodeURIComponent(state);
    assert.equal((await http('GET', `/api/auth/callback?error=access_denied&state=${enc}`, { cookie: u.cookie })).headers.get('location'), '/?error=ml_access_denied');
    assert.equal((await http('GET', `/api/auth/callback?state=${enc}`, { cookie: u.cookie })).headers.get('location'), '/?error=invalid_callback');
    mockMl({}, {});
    assert.equal((await http('GET', `/api/auth/callback?code=boom&state=${enc}`, { cookie: u.cookie })).headers.get('location'), '/?error=ml_auth_failed');
  });

  test('crypto: roundtrip, random IV, tamper detection', () => {
    const a = cryptoSvc.encrypt('token'), b = cryptoSvc.encrypt('token');
    assert.notEqual(a, b);
    assert.equal(cryptoSvc.decrypt(a), 'token');
    assert.equal(cryptoSvc.decrypt(cryptoSvc.encrypt('')), '');
    const parts = a.split(':');
    parts[1] = parts[1].slice(0, -2) + (parts[1].endsWith('00') ? '11' : '00');
    assert.throws(() => cryptoSvc.decrypt(parts.join(':')));
  });
});

// =====================================================================
describe('Job queue and publishing', () => {
  let restore = [];
  const prop = id => ({ id: String(id), title: `Casa ${id}`, price: 100, description: 'd', images: ['https://img/1.jpg'], bedrooms: 3 });
  beforeEach(async () => {
    restore.forEach(f => f()); restore = [];
    await db.query('DELETE FROM publishing_jobs');
  });

  test('POST /api/ml/publish: auth, ML connection and input validation', async () => {
    assert.equal((await http('POST', '/api/ml/publish', { body: { propertyUrl: 'x' } })).status, 401);
    const u = await makeUser();
    assert.equal((await http('POST', '/api/ml/publish', { cookie: u.cookie, body: { propertyUrl: 'https://p/1' } })).status, 401, 'not connected to ML');
    await connectMl(u.id);
    assert.equal((await http('POST', '/api/ml/publish', { cookie: u.cookie, body: {} })).status, 400);
    const ok = await http('POST', '/api/ml/publish', { cookie: u.cookie, body: { propertyUrl: 'https://plusval.com.do/propiedad/1' } });
    assert.equal(ok.status, 200);
    assert.ok(ok.json.ok && ok.json.jobId);
    const job = (await db.query('SELECT * FROM publishing_jobs WHERE id = $1', [ok.json.jobId])).rows[0];
    assert.equal(job.status, 'pending');
    assert.equal(job.user_id, u.id);
  });

  test('job status endpoints: own jobs only, 404 for others, 400 for bad ids, 401 anonymous', async () => {
    const a = await makeUser(), b = await makeUser();
    const jobId = (await registry.createPublishingJob(a.id, 'https://p/status')).jobId;
    const own = await http('GET', `/api/ml/jobs/${jobId}`, { cookie: a.cookie });
    assert.equal(own.status, 200);
    assert.equal(own.json.job.status, 'pending');
    assert.equal((await http('GET', `/api/ml/jobs/${jobId}`, { cookie: b.cookie })).status, 404, 'other user cannot see it');
    assert.equal((await http('GET', '/api/ml/jobs/abc', { cookie: a.cookie })).status, 400);
    assert.equal((await http('GET', '/api/ml/jobs/999999', { cookie: a.cookie })).status, 404);
    assert.equal((await http('GET', `/api/ml/jobs/${jobId}`)).status, 401);
    assert.deepEqual((await http('GET', '/api/ml/jobs', { cookie: a.cookie })).json.jobs.map(j => j.id), [jobId]);
    assert.deepEqual((await http('GET', '/api/ml/jobs', { cookie: b.cookie })).json.jobs, []);
  });

  test('acquirePendingJob is FIFO, locks the job, and never hands out the same job twice', async () => {
    const u = await makeUser();
    const j1 = (await registry.createPublishingJob(u.id, 'https://p/1')).jobId;
    const j2 = (await registry.createPublishingJob(u.id, 'https://p/2')).jobId;
    const a = await jobs.acquirePendingJob();
    assert.equal(a.id, j1);
    assert.ok(a.locked_at);
    const b = await jobs.acquirePendingJob();
    assert.equal(b.id, j2, 'locked job is skipped');
    assert.equal(await jobs.acquirePendingJob(), null);
  });

  test('concurrent workers never process the same job twice', async () => {
    const u = await makeUser();
    for (let i = 0; i < 6; i++) await registry.createPublishingJob(u.id, `https://p/${i}`);
    const got = await Promise.all(Array.from({ length: 6 }, () => jobs.acquirePendingJob()));
    const ids = got.filter(Boolean).map(j => j.id);
    assert.equal(new Set(ids).size, ids.length, 'no duplicates');
  });

  test('successful job publishes via ML, records inventory and completes', async () => {
    const u = await makeUser(); await connectMl(u.id);
    let seen;
    restore.push(patch(scraper, 'scrapeProperty', async url => prop(77)));
    restore.push(patch(ml, 'publishItem', async (p, token) => { seen = { p, token }; return { id: 'MRD1', permalink: 'https://inmueble.mercadolibre.com.do/MRD-1' }; }));
    const id = (await registry.createPublishingJob(u.id, 'https://plusval.com.do/propiedad/77')).jobId;
    await jobs.processJob(await jobs.acquirePendingJob());

    assert.equal(seen.token, 'access-1');
    assert.equal(seen.p.id, '77', 'publishItem receives the scraped property (regression: used to get a prebuilt payload)');
    const job = (await db.query('SELECT * FROM publishing_jobs WHERE id = $1', [id])).rows[0];
    assert.equal(job.status, 'completed');
    assert.equal(job.result.id, 'MRD1');
    assert.ok(job.completed_at);
    assert.ok(await registry.isPublishedByUser('77', u.id));
    const inv = await http('GET', '/api/inventory', { cookie: u.cookie });
    assert.equal(inv.json.count, 1);
    assert.equal(inv.json.items[0].mlUrl, 'https://inmueble.mercadolibre.com.do/MRD-1');
  });

  test('failing job is retried then marked failed with the error message', async () => {
    const u = await makeUser(); await connectMl(u.id);
    restore.push(patch(scraper, 'scrapeProperty', async () => prop(5)));
    restore.push(patch(ml, 'publishItem', async () => { throw new Error('ML rejected item'); }));
    const id = (await registry.createPublishingJob(u.id, 'https://p/5')).jobId;
    for (let attempt = 1; attempt <= 3; attempt++) {
      const j = await jobs.acquirePendingJob();
      assert.ok(j, `attempt ${attempt} acquirable`);
      await jobs.processJob(j);
    }
    const job = (await db.query('SELECT * FROM publishing_jobs WHERE id = $1', [id])).rows[0];
    assert.equal(job.status, 'failed');
    assert.match(job.error_message, /ML rejected item/);
    assert.equal(await jobs.acquirePendingJob(), null, 'failed job is not picked up again');
    assert.ok(!(await registry.isPublishedByUser('5', u.id)));
  });

  test('job for a user without ML account fails cleanly', async () => {
    const u = await makeUser();
    const id = (await registry.createPublishingJob(u.id, 'https://p/9')).jobId;
    for (let i = 0; i < 3; i++) await jobs.processJob(await jobs.acquirePendingJob());
    const job = (await db.query('SELECT * FROM publishing_jobs WHERE id = $1', [id])).rows[0];
    assert.equal(job.status, 'failed');
    assert.match(job.error_message, /Mercado Libre/);
  });

  test('scraper failure is recorded as a job error', async () => {
    const u = await makeUser(); await connectMl(u.id);
    restore.push(patch(scraper, 'scrapeProperty', async () => { throw new Error('plusval unreachable'); }));
    const id = (await registry.createPublishingJob(u.id, 'https://p/3')).jobId;
    for (let i = 0; i < 3; i++) await jobs.processJob(await jobs.acquirePendingJob());
    const job = (await db.query('SELECT * FROM publishing_jobs WHERE id = $1', [id])).rows[0];
    assert.match(job.error_message, /plusval unreachable/);
  });

  test('expired access token is refreshed before publishing and persisted', async () => {
    const u = await makeUser(); await connectMl(u.id, { expiresInSec: -10 });
    let tokenUsed;
    restore.push(patch(ml, 'refreshAccessToken', async rt => { assert.equal(rt, 'refresh-1'); return { access_token: 'access-NEW', refresh_token: 'refresh-NEW', expires_in: 21600 }; }));
    restore.push(patch(scraper, 'scrapeProperty', async () => prop(11)));
    restore.push(patch(ml, 'publishItem', async (p, token) => { tokenUsed = token; return { id: 'M', permalink: 'https://x/y' }; }));
    await registry.createPublishingJob(u.id, 'https://p/11');
    await jobs.processJob(await jobs.acquirePendingJob());
    assert.equal(tokenUsed, 'access-NEW');
    const acc = await auth.getMlAccount(u.id);
    assert.equal(acc.accessToken, 'access-NEW');
    assert.equal(acc.refreshToken, 'refresh-NEW');
  });

  test('expired token without a refresh token fails with a reconnect message', async () => {
    const u = await makeUser(); await connectMl(u.id, { expiresInSec: -10, refresh: '' });
    await registry.createPublishingJob(u.id, 'https://p/12');
    for (let i = 0; i < 3; i++) await jobs.processJob(await jobs.acquirePendingJob());
    const job = (await db.query('SELECT * FROM publishing_jobs WHERE user_id = $1', [u.id])).rows[0];
    assert.match(job.error_message, /reconecta/);
  });

  test('valid token is not refreshed', async () => {
    const u = await makeUser(); await connectMl(u.id);
    restore.push(patch(ml, 'refreshAccessToken', async () => { throw new Error('should not refresh'); }));
    const acc = await auth.getMlAccount(u.id);
    assert.equal((await jobs.ensureFreshToken(u.id, acc)).accessToken, 'access-1');
  });
});

// =====================================================================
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

// =====================================================================
describe('Sync', () => {
  const push = (u, body) => http('POST', '/api/sync/inventory', { cookie: u.cookie, body });
  const row = async (u, id) => (await db.query('SELECT * FROM inventory WHERE user_id = $1 AND property_id = $2', [u.id, id])).rows[0];

  test('requires authentication', async () => {
    assert.equal((await http('POST', '/api/sync/inventory', { body: { items: [] } })).status, 401);
  });

  test('empty sync returns an empty result and a cursor', async () => {
    const u = await makeUser();
    const r = await push(u, {});
    assert.equal(r.status, 200);
    assert.deepEqual([r.json.applied, r.json.conflicts, r.json.rejected, r.json.serverItems], [[], [], [], []]);
    assert.ok(Date.parse(r.json.cursor) < Date.parse(r.json.serverTime));
  });

  test('new client items are inserted and keep the client updatedAt', async () => {
    const u = await makeUser();
    const r = await push(u, { items: [item(1), item(2)] });
    assert.deepEqual(r.json.applied.sort(), ['1', '2']);
    assert.equal((await row(u, '1')).updated_at.getTime(), T0);
  });

  test('newer client edit wins over the server', async () => {
    const u = await makeUser();
    await push(u, { items: [item(1)] });
    const r = await push(u, { items: [item(1, { title: 'Edited', updatedAt: iso(T0 + 1000) })] });
    assert.deepEqual(r.json.applied, ['1']);
    assert.equal((await row(u, '1')).title, 'Edited');
  });

  test('older client edit loses and the server version is returned as a conflict', async () => {
    const u = await makeUser();
    await push(u, { items: [item(1, { title: 'Server', updatedAt: iso(T0 + 5000) })] });
    const r = await push(u, { items: [item(1, { title: 'Stale', updatedAt: iso(T0) })] });
    assert.deepEqual(r.json.applied, []);
    assert.equal(r.json.conflicts.length, 1);
    assert.equal(r.json.conflicts[0].winner, 'server');
    assert.equal(r.json.conflicts[0].server.title, 'Server');
    assert.equal((await row(u, '1')).title, 'Server');
  });

  test('identical timestamp is a no-op (idempotent re-sync, no conflict)', async () => {
    const u = await makeUser();
    await push(u, { items: [item(1)] });
    const r = await push(u, { items: [item(1)] });
    assert.deepEqual([r.json.applied, r.json.conflicts], [[], []]);
  });

  test('equal timestamp with different content: server wins deterministically', async () => {
    const u = await makeUser();
    await push(u, { items: [item(1, { title: 'A' })] });
    await push(u, { items: [item(1, { title: 'B' })] });
    assert.equal((await row(u, '1')).title, 'A');
  });

  test('a newer delete wins; an older delete loses; a newer edit resurrects', async () => {
    const u = await makeUser();
    await push(u, { items: [item(1), item(2, { updatedAt: iso(T0 + 9000) })] });
    const r = await push(u, { items: [
      item(1, { deleted: true, updatedAt: iso(T0 + 1000) }),
      item(2, { deleted: true, updatedAt: iso(T0 + 1000) }),
    ] });
    assert.deepEqual(r.json.applied, ['1']);
    assert.equal(r.json.conflicts[0].propertyId, '2');
    assert.ok((await row(u, '1')).deleted_at);
    assert.equal((await row(u, '2')).deleted_at, null);
    // edit newer than the delete brings it back
    await push(u, { items: [item(1, { title: 'Back', updatedAt: iso(T0 + 2000) })] });
    assert.equal((await row(u, '1')).deleted_at, null);
    assert.equal((await row(u, '1')).title, 'Back');
  });

  test('server-side deletion is propagated to the client as deleted:true', async () => {
    const u = await makeUser();
    await push(u, { items: [item(1)] });
    const r = await push(u, { items: [item(1, { updatedAt: iso(T0 - 1000) })] });
    assert.equal(r.json.conflicts[0].server.deleted, false);
    await db.query('UPDATE inventory SET deleted_at = NOW(), updated_at = $2, synced_at = NOW() WHERE user_id = $1', [u.id, new Date(T0 + 7000)]);
    const pull = await push(u, { items: [], since: iso(T0) });
    assert.equal(pull.json.serverItems[0].deleted, true);
  });

  test('pull returns only changes after the cursor and never echoes what the client just sent', async () => {
    const u = await makeUser();
    const first = await push(u, { items: [item(1), item(2)] });
    // second device pushes item 3 and sees 1,2 on first full pull
    const full = await push(u, { items: [] });
    assert.deepEqual(full.json.serverItems.map(i => i.propertyId).sort(), ['1', '2']);
    await new Promise(r => setTimeout(r, 20));
    await push(u, { items: [item(3)] });
    const since = await push(u, { items: [item(4)], since: first.json.serverTime });
    assert.deepEqual(since.json.serverItems.map(i => i.propertyId), ['3'], 'only item 3 is new for this client; 4 was just sent');
    assert.deepEqual(since.json.applied, ['4']);
  });

  test('clock skew: a device with a lagging clock does not make another device miss its change', async () => {
    const u = await makeUser();
    const deviceBCursor = (await push(u, {})).json.serverTime; // B synced just now
    await new Promise(r => setTimeout(r, 20));
    // Device A has an old clock: its edit is stamped 10 minutes before B's cursor.
    await push(u, { items: [item(1, { updatedAt: iso(Date.now() - 600_000) })] });
    const b = await push(u, { items: [], since: deviceBCursor });
    assert.deepEqual(b.json.serverItems.map(i => i.propertyId), ['1']);
  });

  test('per-item validation rejects bad items but applies the good ones', async () => {
    const u = await makeUser();
    const r = await push(u, { items: [
      item(1),
      item('', {}),
      item(2, { updatedAt: 'not-a-date' }),
      item(3, { updatedAt: iso(Date.now() + 3600_000) }),
      item(4, { mlUrl: 'javascript:alert(1)' }),
      item(5, { title: 'x'.repeat(501) }),
      item(1),
      'string-item',
      null,
      { propertyId: 'z' },
    ] });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.applied, ['1']);
    assert.equal(r.json.rejected.length, 9);
    assert.ok(r.json.rejected.some(x => /futuro/.test(x.error)));
    assert.ok(r.json.rejected.some(x => /duplicado/.test(x.error)));
    assert.ok(r.json.rejected.some(x => /http/.test(x.error)));
  });

  test('request-level validation returns 400', async () => {
    const u = await makeUser();
    assert.equal((await push(u, { items: 'nope' })).status, 400);
    assert.equal((await push(u, { items: [], since: 'garbage' })).status, 400);
    const big = Array.from({ length: sync.MAX_ITEMS + 1 }, (_, i) => item(i));
    const r = await push(u, { items: big });
    assert.equal(r.status, 400);
    assert.match(r.json.error, /Máximo/);
  });

  test('users can only affect their own inventory (body userId is ignored)', async () => {
    const a = await makeUser(), b = await makeUser();
    await push(a, { items: [item(1, { title: 'A-owned' })] });
    await push(b, { userId: a.id, user_id: a.id, items: [item(1, { title: 'B-owned', updatedAt: iso(T0 + 9999) })] });
    assert.equal((await row(a, '1')).title, 'A-owned');
    assert.equal((await row(b, '1')).title, 'B-owned');
    const pullB = await push(b, {});
    assert.deepEqual(pullB.json.serverItems.map(i => i.title), ['B-owned']);
  });

  test('items published through the job queue are visible to sync pulls', async () => {
    const u = await makeUser();
    const cursor = (await push(u, {})).json.serverTime;
    await new Promise(r => setTimeout(r, 20));
    await registry.markPublished(u.id, 'J1', 'From job', 'https://s', 'https://m', 'M');
    const r = await push(u, { since: cursor });
    assert.deepEqual(r.json.serverItems.map(i => i.propertyId), ['J1']);
  });

  test('local client helpers: toSyncItems / mergeServer', () => {
    const local = { 10: { title: 'L', sourceUrl: 'https://s', mlUrl: 'https://m', publishedAt: iso(T0) } };
    const items = syncLocal.toSyncItems(local);
    assert.equal(items[0].updatedAt, iso(T0), 'falls back to publishedAt');
    const merged = syncLocal.mergeServer(local, [
      { propertyId: '11', title: 'S', sourceUrl: 'https://s2', mlUrl: 'https://m2', publishedAt: iso(T0), updatedAt: iso(T0 + 1) },
      { propertyId: '10', deleted: true },
    ]);
    assert.deepEqual(Object.keys(merged), ['11']);
    assert.deepEqual(syncLocal.toSyncItems(undefined), []);
  });
});

// =====================================================================
describe('JSON to PostgreSQL migration', () => {
  const users = () => ({
    alice: { password: auth.hashPassword('alice-password-1'), phone: '8091', whatsapp: '8092' },
    Bob: { password: auth.hashPassword('bob-password-22') },
  });
  const inventory = () => ({
    alice: { 100: { title: 'T1', sourceUrl: 'https://s/100', mlUrl: 'https://m/100', publishedAt: '2026-10-01T10:00:00.000Z' }, 101: { title: 'T2', publishedAt: '2026-10-02T10:00:00.000Z' } },
    ghost: { 1: { title: 'orphan' } },
  });
  const counts = async c => (await c.query('SELECT (SELECT COUNT(*)::int FROM users) AS u, (SELECT COUNT(*)::int FROM inventory) AS i')).rows[0];
  let c;
  beforeEach(async () => { await pg.reset(); c = await pg.pool.connect(); });
  afterEach(() => { c?.release(); c = null; });

  test('validation: bad hash, duplicates (case-insensitive), invalid date, non-object', () => {
    const v = migrator.validate(
      { a: { password: 'plain' }, B: { password: auth.hashPassword('x') }, b: { password: auth.hashPassword('x') } },
      { B: { 1: { publishedAt: 'bogus' } } }
    );
    assert.ok(v.errors.some(e => /formato/.test(e)));
    assert.ok(v.errors.some(e => /duplicado/.test(e)));
    assert.ok(v.errors.some(e => /publishedAt/.test(e)));
    assert.ok(migrator.validate([], {}).errors.length);
    assert.ok(migrator.validate({}, 'x').errors.length);
  });

  test('validation errors abort before touching the database', async () => {
    await assert.rejects(migrator.migrateData(c, { a: { password: 'bad' } }, {}), /Validación falló/);
    assert.deepEqual(await counts(c), { u: 0, i: 0 });
  });

  test('dry run executes fully but changes nothing', async () => {
    const stats = await migrator.migrateData(c, users(), inventory(), { dryRun: true });
    assert.equal(stats.usersInserted, 2);
    assert.equal(stats.inventoryInserted, 2);
    assert.deepEqual(await counts(c), { u: 0, i: 0 });
  });

  test('real run migrates users (lower-cased), inventory, skips orphans with a warning', async () => {
    const logs = [];
    const stats = await migrator.migrateData(c, users(), inventory(), { log: m => logs.push(m) });
    assert.deepEqual([stats.usersInserted, stats.inventoryInserted, stats.warnings], [2, 2, 1]);
    assert.ok(logs.some(l => /ghost/.test(l)));
    const names = (await c.query('SELECT username FROM users ORDER BY username')).rows.map(r => r.username);
    assert.deepEqual(names, ['alice', 'bob']);
    const phone = (await c.query("SELECT phone, whatsapp FROM users WHERE username = 'alice'")).rows[0];
    assert.deepEqual(phone, { phone: '8091', whatsapp: '8092' });
  });

  test('migrated users can log in with their original password', async () => {
    await migrator.migrateData(c, users(), inventory());
    const ok = await http('POST', '/api/login', { body: { user: 'alice', password: 'alice-password-1' } });
    assert.equal(ok.status, 200);
    const bad = await http('POST', '/api/login', { body: { user: 'alice', password: 'wrong-password-1' } });
    assert.equal(bad.status, 401);
  });

  test('migrated inventory is syncable (synced_at set) and idempotent on re-run', async () => {
    await migrator.migrateData(c, users(), inventory());
    const again = await migrator.migrateData(c, users(), inventory());
    assert.deepEqual([again.usersInserted, again.usersSkipped, again.inventoryInserted, again.inventorySkipped], [0, 2, 0, 2]);
    assert.deepEqual(await counts(c), { u: 2, i: 2 });
    assert.equal((await c.query('SELECT COUNT(*)::int n FROM inventory WHERE synced_at IS NULL')).rows[0].n, 0);
  });

  test('existing users are never overwritten', async () => {
    await c.query("INSERT INTO users (username, password_hash) VALUES ('alice', 'keep-me')");
    await migrator.migrateData(c, users(), inventory());
    assert.equal((await c.query("SELECT password_hash FROM users WHERE username = 'alice'")).rows[0].password_hash, 'keep-me');
  });

  test('a failure midway rolls everything back', async () => {
    let inventoryInserts = 0;
    const flaky = {
      query: (sql, params) => {
        if (/INSERT INTO inventory/.test(sql) && ++inventoryInserts === 2) return Promise.reject(new Error('disk full'));
        return c.query(sql, params);
      },
    };
    await assert.rejects(migrator.migrateData(flaky, users(), inventory()), /disk full/);
    assert.deepEqual(await counts(c), { u: 0, i: 0 });
  });

  test('parseArgs handles flags and rejects unknown ones', () => {
    assert.equal(migrator.parseArgs(['--dry-run']).dryRun, true);
    assert.equal(migrator.parseArgs(['--users', '/tmp/u.json']).users, '/tmp/u.json');
    assert.throws(() => migrator.parseArgs(['--wat']));
  });

  test('the real data files validate cleanly (if present)', () => {
    const fs = require('node:fs');
    const dir = path.join(__dirname, '..', 'data');
    if (!fs.existsSync(path.join(dir, 'users.json'))) return;
    const v = migrator.validate(JSON.parse(fs.readFileSync(path.join(dir, 'users.json'))), JSON.parse(fs.readFileSync(path.join(dir, 'inventory.json'))));
    assert.deepEqual(v.errors, []);
  });
});

// =====================================================================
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
    const pre = (origin) => http('OPTIONS', '/api/sync/inventory', { headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' } });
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
