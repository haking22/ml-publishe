# Architecture

## Overview

```
 Browser (UI, public/)                 Mac (optional, legacy)
        |  HTTPS, session cookie          |  Chrome automation + data/inventory.json
        v                                  |  scripts/sync-local.js
 +--------------------------------------+ |
 |  Express app (src/backend/server.js) |<+  POST /api/sync/inventory
 |   - CORS allowlist, /healthz         |
 |   - auth (HMAC session cookie)       |        Mercado Libre
 |   - OAuth start/callback  ---------------->  auth + api (HTTPS)
 |   - /api/ml/publish -> job queue     |              ^
 |   - /api/ml/jobs, /api/inventory     |              |
 |   - /api/sync/inventory              |              |
 |                                      |              |
 |  Job processor (same process, loop)  |--------------+
 |   acquire -> refresh token -> scrape |   publishItem(property, token)
 |   -> publish -> markPublished        |
 +------------------+-------------------+
                    | pg pool (SSL in production)
                    v
              PostgreSQL (Railway)
```

Everything that matters for publishing runs in one Node process: the HTTP API and the job processor loop. The Mac is not required for the API-based flow; it only matters for the legacy Chrome flow and as a sync peer for `inventory.json`.

## Components

| Path | Responsibility |
|------|---------------|
| `src/backend/server.js` | Express app, routes, `start()`; exports `app` for tests |
| `src/backend/cors.js` | Origin allowlist CORS (credentialed) |
| `src/backend/auth.js` | scrypt password hashing, signed session token (HMAC-SHA256, 12 h), login lockout (5 tries / 15 min, in memory), ML account storage |
| `src/backend/crypto.js` | AES-256-GCM for ML tokens (`ENCRYPTION_KEY`) |
| `src/backend/db.js` | pg pool, SSL when `NODE_ENV=production` |
| `src/backend/registry.js` | inventory + job queue data access |
| `src/backend/services/job-processor.js` | queue worker: lock job, refresh token, scrape, publish, record, retry (3 attempts) |
| `src/backend/services/mercado-libre.js` | ML HTTP client (token exchange / refresh, user info, publish) |
| `src/backend/services/scraper.js` | Plusval property scraper |
| `src/backend/services/sync.js` | timestamp conflict resolution sync (see SYNC.md) |
| `scripts/db/` | SQL migrations (`001`..`003`), `migrate.js`, `migrate-from-json.js`, `set-user-password.js` |
| `scripts/sync-local.js` | Mac-side sync client |
| `src/browser/`, `/api/chrome/*`, `/api/ml/batch` | legacy Chrome automation (Mac only) |
| `tests/phase8.test.js` | integration suite on real PostgreSQL |

## Data model (PostgreSQL)

- `users` (username unique, scrypt hash, phone, whatsapp)
- `ml_accounts` (1 per user; access/refresh tokens AES-GCM encrypted; `expires_at`)
- `inventory` (unique per `(user_id, property_id)`; `updated_at` = conflict clock, `synced_at` = server pull cursor, `deleted_at` soft delete)
- `publishing_jobs` (`pending` -> `completed` / `failed`; `attempts`, `locked_at`, `result` jsonb, `error_message`)
- `legal_acceptance` (table exists; the app still uses a file, see limitations)
- `schema_migrations`

## Key flows

**Login**: `POST /api/login` -> scrypt verify -> `mlp_session` cookie (HttpOnly, SameSite=Lax, Secure behind HTTPS proxy). All other routes require it (middleware), except `/healthz`, login pages, `/legal/*`.

**Connect Mercado Libre**: `GET /api/auth/start` returns the ML URL with `state` = signed token of the user; ML redirects to `/api/auth/callback`; state is verified and must match the session user; tokens are exchanged, encrypted and stored.

**Publish**: `POST /api/ml/publish {propertyUrl}` inserts a `pending` job and returns `jobId`. The worker picks jobs FIFO using `UPDATE ... WHERE id = (SELECT ... FOR UPDATE)` with a 30 s lock window, refreshes the token if it expires within 60 s, scrapes, publishes, upserts `inventory`, marks the job `completed`. Failures increment `attempts`; at 3 the job is `failed`. Poll `GET /api/ml/jobs/:id`.

**Sync**: see SYNC.md.

## Design decisions

- Option B (Mac local + web job queue) in practice: the queue and the ML API publisher live on the web side; the Mac keeps its inventory in sync instead of being a required worker.
- Cookie sessions with explicit CORS allowlist rather than bearer tokens, because the UI is same-origin.
- Server clock for pull cursors, client clock only for conflict ordering with a 5 min future-skew guard.
- Tests use a real PostgreSQL, because the interesting bugs (SQL type inference, locking, rollback) do not show up on fakes.

## Limitations / future work

- UI not yet wired to the job queue; `public/ml-oauth.js` references a missing endpoint.
- Single instance assumed (in-memory lockout, in-process worker; the job lock itself is safe for several workers).
- Legal acceptance still file based and global.
- Whole-item last-writer-wins; no field-level merge.
- ML publish payload unverified against the real API.
