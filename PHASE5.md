# Phase 5: Server configuration

## Changes

| Area | Before | After |
|------|--------|-------|
| Bind address | `127.0.0.1` hardcoded | `HOST` env var, default `0.0.0.0` |
| CORS | none | `src/backend/cors.js`, allowlist from `CORS_ORIGINS` |
| Proxy | not configured | `trust proxy = 1` (Railway terminates TLS) |
| Health check | none | `GET /healthz` (public) |
| Startup | listened on `require` | `start()` only when run directly; `app` exported for tests |

## Binding

`server.js` listens on `HOST:PORT`. `HOST` defaults to `0.0.0.0` so a container
host can reach it. Set `HOST=127.0.0.1` to keep the Mac-only behaviour.

## CORS

Sessions are cookie based, so `Access-Control-Allow-Origin: *` cannot be used
(browsers refuse it together with credentials). The middleware therefore uses
an explicit allowlist:

```
CORS_ORIGINS=https://app.example.com,https://other.example.com
```

- Listed origin: gets `Allow-Origin` (echoed), `Allow-Credentials: true`, methods and headers.
- Unlisted origin: no CORS headers, the browser blocks the response; a preflight returns 403.
- Same-origin requests (the bundled UI) never need CORS.
- Empty `CORS_ORIGINS` means no cross-origin access.

Clients on another origin must send `credentials: 'include'`. For cross-site
cookies you would also need `SameSite=None; Secure`; the current cookie is
`SameSite=Lax`, so serve the UI from the same site as the API (the default).

## Fixes made along the way (found while wiring Phase 4 into the server)

- `/api/login` did not `await` the async `auth.login`, so login always failed.
- `/api/session`, `/api/profile` used async profile functions synchronously; `saveUserProfile` signature and `users.phone` column (migration `002_add_phone.sql`) now agree.
- `/api/inventory` treated DB rows as the old JSON object.
- OAuth `state` was the raw user id (forgeable, allows linking an attacker's ML account to a victim). It is now a signed session token checked against the session.

## Known leftovers (not changed)

- `POST /api/ml/batch` and the second `POST /api/ml/publish` handler are the legacy Chrome flow. The second `publish` is unreachable (shadowed by the job-queue handler); `batch` still uses the old JSON-style registry calls and will not work against PostgreSQL.
- Legal acceptance is a single global file, not per user.
