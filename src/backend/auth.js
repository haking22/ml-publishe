const crypto = require('node:crypto');
const db = require('./db');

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
  if (!s || s.length < 32) throw new Error('SESSION_SECRET requerido (mínimo 32 caracteres)');
  return s;
}

const sign = data => crypto.createHmac('sha256', secret()).update(data).digest('base64url');

function createToken(userId) {
  const payload = Buffer.from(JSON.stringify({ id: userId, exp: Date.now() + SESSION_HOURS * 3600 * 1000 })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

function readToken(token) {
  const [payload, mac] = String(token || '').split('.');
  if (!payload || !mac) return null;
  const expected = sign(payload);
  if (mac.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return data.exp > Date.now() ? data.id : null;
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

const fails = new Map();

async function login(req, username, password) {
  const key = String(username || '').toLowerCase();
  const entry = fails.get(key);

  if (entry && entry.count >= MAX_FAILS && entry.until > Date.now()) {
    const minutes = Math.ceil((entry.until - Date.now()) / 60000);
    return { ok: false, status: 429, error: `Demasiados intentos. Espera ${minutes} min y vuelve a intentar.` };
  }

  try {
    const result = await db.query('SELECT id, password_hash FROM users WHERE username = $1', [key]);
    const user = result.rows[0];

    const valid = user && verifyPassword(password, user.password_hash);

    if (!valid) {
      const next = { count: (entry && entry.until > Date.now() ? entry.count : 0) + 1, until: Date.now() + LOCK_MINUTES * 60000 };
      fails.set(key, next);
      return { ok: false, status: 401, error: 'Usuario o contraseña incorrectos' };
    }

    fails.delete(key);
    return { ok: true, userId: user.id, cookie: sessionCookie(req, createToken(user.id), SESSION_HOURS * 3600) };
  } catch (err) {
    console.error('Login error:', err.message);
    return { ok: false, status: 500, error: 'Error en servidor' };
  }
}

async function createUser(username, password, whatsapp = null) {
  const key = String(username || '').toLowerCase();

  try {
    const passwordHash = hashPassword(password);
    const result = await db.query(
      'INSERT INTO users (username, password_hash, whatsapp) VALUES ($1, $2, $3) RETURNING id',
      [key, passwordHash, whatsapp]
    );
    return { ok: true, userId: result.rows[0].id };
  } catch (err) {
    if (err.code === '23505') { // Unique constraint
      return { ok: false, error: 'El usuario ya existe' };
    }
    console.error('Create user error:', err.message);
    return { ok: false, error: 'Error creando usuario' };
  }
}

async function getUserProfile(userId) {
  try {
    const result = await db.query('SELECT username, phone, whatsapp FROM users WHERE id = $1', [userId]);
    return result.rows[0] || null;
  } catch (err) {
    console.error('Get profile error:', err.message);
    return null;
  }
}

async function saveUserProfile(userId, phone, whatsapp) {
  try {
    await db.query('UPDATE users SET phone = $1, whatsapp = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3', [phone, whatsapp, userId]);
    return true;
  } catch (err) {
    console.error('Save profile error:', err.message);
    return false;
  }
}

const logoutCookie = req => sessionCookie(req, '', 0);

async function saveMlAccount(userId, mlUserId, accessToken, refreshToken, expiresIn = 21600) {
  const crypto = require('./crypto');
  try {
    const expiresAt = new Date(Date.now() + expiresIn * 1000);
    const result = await db.query(
      `INSERT INTO ml_accounts (user_id, ml_user_id, access_token_encrypted, refresh_token_encrypted, expires_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id) DO UPDATE SET
       ml_user_id = $2, access_token_encrypted = $3, refresh_token_encrypted = $4, expires_at = $5,
       updated_at = CURRENT_TIMESTAMP`,
      [userId, mlUserId, crypto.encrypt(accessToken), crypto.encrypt(refreshToken), expiresAt]
    );
    return { ok: true };
  } catch (err) {
    console.error('Save ML account error:', err.message);
    return { ok: false, error: 'Error guardando cuenta de Mercado Libre' };
  }
}

async function getMlAccount(userId) {
  const crypto = require('./crypto');
  try {
    const result = await db.query(
      'SELECT * FROM ml_accounts WHERE user_id = $1',
      [userId]
    );
    if (!result.rows[0]) return null;

    const account = result.rows[0];
    return {
      mlUserId: account.ml_user_id,
      accessToken: crypto.decrypt(account.access_token_encrypted),
      refreshToken: crypto.decrypt(account.refresh_token_encrypted),
      expiresAt: account.expires_at,
    };
  } catch (err) {
    console.error('Get ML account error:', err.message);
    return null;
  }
}

module.exports = {
  hashPassword,
  verifyPassword,
  currentUser,
  createToken,
  readToken,
  login,
  createUser,
  logoutCookie,
  saveUserProfile,
  getUserProfile,
  saveMlAccount,
  getMlAccount
};
