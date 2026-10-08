# Phase 8: Test results

Run: `npm test` (Node built-in test runner, no extra framework).
Last run: 2026-10-08, Node v26.10.0, embedded PostgreSQL 18.

**68 tests, 68 passed, 0 failed, 0 skipped. ~6 s.**

## How it is tested

- `tests/phase8.test.js` boots the real Express app and talks to it over HTTP.
- Database: a real PostgreSQL started by `embedded-postgres` (npm dev dependency, no install needed on the machine), with all `scripts/db/*.sql` migrations applied. An in-memory fake (pg-mem) was tried first and rejected: it does not roll back transactions and mishandles `ON CONFLICT DO NOTHING ... RETURNING`, which would have made the rollback and idempotency tests meaningless.
- Mercado Libre HTTP calls and the Plusval scraper are replaced by in-process fakes. **No real Mercado Libre call is made, so the real ML API contract (endpoints, payload, category) is NOT verified by these tests.**

## Coverage

| Area | Tests | Highlights |
|------|-------|-----------|
| Auth | 14 | 401 gating, redirect, cookie flags (HttpOnly, SameSite, Secure behind proxy), generic error for bad user vs bad password, non-string / empty credentials, SQL injection string, lockout after 5 attempts, forged/tampered/expired tokens, scrypt hashing, duplicate user, profile, malformed JSON |
| OAuth | 8 | auth URL, signed state, tokens stored encrypted, forged state, replayed state from another session, ML error / missing code / exchange failure, AES-GCM roundtrip + tamper detection |
| Job queue / publishing | 11 | validation, FIFO, locking, 6 concurrent workers get distinct jobs, success path, 3 retries then failed, no ML account, scraper failure, token refresh, no refresh token, status endpoints with per-user isolation |
| Inventory | 3 | per-user isolation, upsert, soft-delete restore, empty |
| Sync | 16 | all conflict cases (newer / older / equal / delete vs edit), cursor pulls, no echo, clock skew, per-item validation, request limits, user isolation, job-to-sync visibility, local client helpers |
| Migration | 10 | validation, dry run, idempotency, no overwrite, rollback on mid-run failure, migrated users can log in, real data files validate |
| Server config | 6 | CORS allow / deny / preflight, no wildcard, binds 0.0.0.0 (verified from a LAN address), HOST=127.0.0.1 stays loopback-only |

## Bugs found by the suite and fixed

1. **`updateJobStatus` always failed on PostgreSQL** (`$1` used with two inferred types). Jobs never left `pending`, so a successfully published property would be published again on the next loop. Fixed with explicit casts.
2. **`crypto.decrypt` rejected empty plaintext.** A missing refresh token (stored as an empty string) made `getMlAccount` fail and the user look disconnected. Fixed.
3. **`job-processor` passed a prebuilt payload to `ml.publishItem`**, which expects the scraped property (`images.map` would throw). Fixed; regression test asserts what is passed.
4. Found earlier while wiring the server: login not awaited, profile/session/inventory using old sync or JSON shapes, forgeable OAuth `state`, no token refresh. See PHASE5.md.

## Not covered / known gaps

- Real Mercado Libre API (publish payload, `category_id: MLC1384` looks like a Chile code and should be verified for Dominican Republic, token endpoint host `auth.mercadolibre.com.do` vs `api.mercadolibre.com`).
- The web UI (`public/index.html`) still uses the legacy streaming Chrome flow (`/api/ml/publish` as NDJSON, `/api/ml/batch`); it is not yet wired to the job queue + `/api/ml/jobs`.
- `public/ml-oauth.js` calls `/api/ml/connect`, which does not exist.
- Multi-instance deployments: the login lockout counter is in memory per process.
- No load testing, no browser/responsive testing (this phase was API level).
