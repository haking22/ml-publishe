// Defenses for the HTTP layer that need no package: security headers with a content policy, a guard against
// writes sent from another site, request limits, an optional HTTP -> HTTPS redirect and one-line security logs.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { parseOrigins } = require('./cors');

const PUBLIC_DIR = path.join(__dirname, '..', '..', 'public');

// One JSON line per event, so a log search for "security" finds every one. Never put a password or token in `extra`.
function securityLog(event, req, extra = {}) {
  console.warn(JSON.stringify({
    security: event,
    at: new Date().toISOString(),
    ip: req?.ip,
    path: req?.path ?? String(req?.url || '').split('?')[0],
    agent: String(req?.get?.('user-agent') ?? req?.headers?.['user-agent'] ?? '').slice(0, 80),
    ...extra
  }));
}

// --- Content policy -------------------------------------------------------------------------------------------
// Each page carries one inline <script> (login.html also one <style>). The policy lists their hashes instead of
// allowing every inline script, so a <script> injected by an attacker would not run. A page is read again
// whenever its file changes, so editing it does not need a restart.
const hashCache = new Map();

function inlineHashes(file) {
  const full = path.join(PUBLIC_DIR, file);
  let mtimeMs;
  try {
    mtimeMs = fs.statSync(full).mtimeMs;
  } catch {
    return { scripts: [], styles: [] };
  }
  const cached = hashCache.get(file);
  if (cached?.mtimeMs === mtimeMs) return cached;
  const html = fs.readFileSync(full, 'utf8');
  const hashOf = text => `'sha256-${crypto.createHash('sha256').update(text).digest('base64')}'`;
  const found = {
    mtimeMs,
    scripts: [...html.matchAll(/<script(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi)].map(m => hashOf(m[1])),
    styles: [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map(m => hashOf(m[1]))
  };
  hashCache.set(file, found);
  return found;
}

// The HTML file a request path serves, if any ("/" is index.html).
function pageFor(reqPath) {
  if (reqPath === '/' || reqPath === '/index.html') return 'index.html';
  return /^\/[A-Za-z0-9_-]+\.html$/.test(reqPath) ? reqPath.slice(1) : null;
}

function contentPolicy(reqPath) {
  const { scripts, styles } = pageFor(reqPath) ? inlineHashes(pageFor(reqPath)) : { scripts: [], styles: [] };
  return [
    "default-src 'self'",
    ["script-src 'self'", ...scripts].join(' '),
    ["style-src 'self'", ...styles, 'https://fonts.googleapis.com'].join(' '),
    "font-src 'self' https://fonts.gstatic.com",
    // Property photos come from Plusval and Mercado Libre over https.
    "img-src 'self' data: blob: https:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'"
  ].join('; ');
}

function securityHeaders() {
  return (req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    // Only over https: a browser that sees this refuses plain http for this host for a year.
    if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    res.setHeader('Content-Security-Policy', contentPolicy(req.path));
    // What the API says about one person's account must not be kept by the browser or a proxy.
    if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
    next();
  };
}

// --- Writes from another site ----------------------------------------------------------------------------------
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Only the host is compared, so a proxy that changes the scheme cannot make the app reject its own pages.
const sameHost = (req, origin) => {
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
};

// True when the request names no origin (a script, curl) or names this site or one listed in CORS_ORIGINS.
function originAllowed(req, allowed = new Set(parseOrigins(process.env.CORS_ORIGINS))) {
  const origin = req.headers.origin;
  return !origin || sameHost(req, origin) || allowed.has(origin);
}

// A page on another site can make the browser send a form or a fetch to this app. The session cookie is SameSite=Lax,
// which already keeps it out of those requests; this rejects them as well, so a missing cookie is not the only defense.
function csrfGuard(allowedOrigins = parseOrigins(process.env.CORS_ORIGINS)) {
  const allowed = new Set(allowedOrigins);
  return (req, res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    const site = req.headers['sec-fetch-site'];
    const origin = req.headers.origin;
    // Browsers always send Sec-Fetch-Site and a page's script cannot change it; scripts and curl send neither header.
    const blocked = site
      ? !(site === 'same-origin' || site === 'none' || (origin && allowed.has(origin)))
      : !originAllowed(req, allowed);
    if (!blocked) return next();
    securityLog('cross_site_blocked', req, { origin: String(origin || '').slice(0, 80), site });
    res.status(403).json({ error: 'Petición no permitida desde otro sitio.' });
  };
}

// --- Request limits ---------------------------------------------------------------------------------------------
const MAX_TRACKED = 50_000;

// At most `max` requests per `windowMs` for each `key(req)` (the client address by default). Memory is bounded:
// finished windows are swept and the table is emptied if it ever reaches MAX_TRACKED.
function rateLimit({ windowMs, max, message = 'Demasiadas solicitudes. Espera un momento y vuelve a intentar.', event = 'rate_limited', key = req => req.ip }) {
  const windows = new Map();
  const sweep = () => {
    const now = Date.now();
    for (const [who, w] of windows) if (w.resetAt <= now) windows.delete(who);
  };
  setInterval(sweep, Math.min(windowMs, 60_000)).unref();
  return (req, res, next) => {
    // For tests that sign in dozens of users from one address. Never set it in production.
    if (process.env.RATE_LIMITS === 'off') return next();
    const now = Date.now();
    const who = String(key(req));
    let w = windows.get(who);
    if (!w || w.resetAt <= now) {
      if (windows.size >= MAX_TRACKED) {
        sweep();
        if (windows.size >= MAX_TRACKED) windows.clear();
      }
      w = { count: 0, resetAt: now + windowMs };
      windows.set(who, w);
    }
    w.count += 1;
    if (w.count <= max) return next();
    res.setHeader('Retry-After', String(Math.ceil((w.resetAt - now) / 1000)));
    // Once per window, not once per rejected request: a flood must not also flood the log.
    if (w.count === max + 1) securityLog(event, req, { limit: max, windowSeconds: Math.round(windowMs / 1000) });
    res.status(429).json({ error: message });
  };
}

// --- HTTPS ----------------------------------------------------------------------------------------------------
// Off unless FORCE_HTTPS is set: behind a proxy that does not send X-Forwarded-Proto it would redirect forever.
function forceHttps(enabled = /^(1|true|yes)$/i.test(process.env.FORCE_HTTPS || '')) {
  return (req, res, next) => {
    if (!enabled || req.secure || req.path === '/healthz') return next();
    res.redirect(308, `https://${req.headers.host}${req.originalUrl}`);
  };
}

module.exports = { securityHeaders, csrfGuard, rateLimit, forceHttps, securityLog, originAllowed, contentPolicy };
