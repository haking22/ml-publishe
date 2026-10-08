/**
 * CORS middleware for multi-user web access.
 *
 * Sessions use cookies, so a wildcard origin is not allowed: the browser
 * rejects "*" together with credentials. Origins must be listed explicitly in
 * CORS_ORIGINS (comma separated). Same-origin requests never need CORS and
 * are unaffected. Requests from unlisted origins get no CORS headers, so the
 * browser blocks the response.
 */
function parseOrigins(value) {
  return String(value || '')
    .split(',')
    .map(s => s.trim().replace(/\/$/, ''))
    .filter(Boolean);
}

function corsMiddleware(allowedOrigins = parseOrigins(process.env.CORS_ORIGINS)) {
  const allowed = new Set(allowedOrigins);
  return (req, res, next) => {
    const origin = req.headers.origin;
    if (origin) res.setHeader('Vary', 'Origin');
    if (origin && allowed.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Max-Age', '600');
    }
    if (req.method === 'OPTIONS' && origin) {
      return res.sendStatus(allowed.has(origin) ? 204 : 403);
    }
    next();
  };
}

module.exports = { corsMiddleware, parseOrigins };
