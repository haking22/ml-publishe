const crypto = require('node:crypto');

const COOKIE = 'mlp_session';
const SESSION_HOURS = 12;
const MAX_FAILS = 5;
const LOCK_MINUTES = 15;

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [scheme, salt, hash] = String(stored || '').split(':');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const candidate = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return expected.length === candidate.length && crypto.timingSafeEqual(candidate, expected);
}

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('Falta SESSION_SECRET (mínimo 32 caracteres). Ejecuta: npm run set-password');
  return s;
}

const sign = data => crypto.createHmac('sha256', secret()).update(data).digest('base64url');

function createToken(user) {
  const payload = Buffer.from(JSON.stringify({ u: user, exp: Date.now() + SESSION_HOURS * 3600 * 1000 })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

function readToken(token) {
  const [payload, mac] = String(token || '').split('.');
  if (!payload || !mac) return null;
  const expected = sign(payload);
  if (mac.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return data.exp > Date.now() && data.u === process.env.APP_USER ? data.u : null;
  } catch {
    return null;
  }
}

function getCookie(req, name) {
  const header = req.headers.cookie || '';
  const match = header.split(/;\s*/).find(c => c.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : null;
}

function isHttps(req) {
  return req.headers['x-forwarded-proto'] === 'https' || req.socket?.encrypted === true;
}

function sessionCookie(req, value, maxAgeSeconds) {
  return [`${COOKIE}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSeconds}`, isHttps(req) ? 'Secure' : null]
    .filter(Boolean).join('; ');
}

const currentUser = req => readToken(getCookie(req, COOKIE));

// In-memory lockout; on serverless it is per instance, which still slows down guessing.
const fails = new Map();

function login(req, user, password) {
  const key = String(user || '').toLowerCase();
  const entry = fails.get(key);
  if (entry && entry.count >= MAX_FAILS && entry.until > Date.now()) {
    const minutes = Math.ceil((entry.until - Date.now()) / 60000);
    return { ok: false, status: 429, error: `Demasiados intentos. Espera ${minutes} min y vuelve a intentar.` };
  }
  const expectedUser = process.env.APP_USER;
  const valid = Boolean(expectedUser) && user === expectedUser && verifyPassword(password, process.env.APP_PASSWORD_HASH);
  if (!valid) {
    const next = { count: (entry && entry.until > Date.now() ? entry.count : 0) + 1, until: Date.now() + LOCK_MINUTES * 60000 };
    fails.set(key, next);
    return { ok: false, status: 401, error: 'Usuario o contraseña incorrectos' };
  }
  fails.delete(key);
  return { ok: true, cookie: sessionCookie(req, createToken(user), SESSION_HOURS * 3600) };
}

const logoutCookie = req => sessionCookie(req, '', 0);

module.exports = { hashPassword, verifyPassword, currentUser, login, logoutCookie };
