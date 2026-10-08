# Pre-launch checklist

Mark each item before opening the app to real users. Items marked (blocker) must be done.

## Security
- [ ] (blocker) `.env.web` removed from git (`git rm --cached .env.web`) and every credential inside it rotated (DB password, ENCRYPTION_KEY, JWT/SESSION secrets, ML secret).
- [ ] (blocker) Production `SESSION_SECRET` (32+ chars) and `ENCRYPTION_KEY` (32 bytes base64) generated fresh, stored only in Railway, `ENCRYPTION_KEY` backed up in a password manager.
- [ ] (blocker) All three migrated users changed their password (they currently share one hash).
- [ ] Site served over HTTPS only; login cookie shows `Secure` + `HttpOnly` in the browser dev tools.
- [ ] `CORS_ORIGINS` contains only origins you control (or is empty).
- [ ] No ML tokens or passwords in logs.

## Data
- [ ] (blocker) `npm run migrate` succeeded on the production database.
- [ ] (blocker) `npm run migrate:json -- --dry-run` clean, then the real run; counts match (3 users, 14 inventory items for the current data).
- [ ] Railway Postgres backups enabled; one restore rehearsed.
- [ ] Original `data/*.json` archived somewhere safe.

## Mercado Libre
- [ ] (blocker) App created for the Dominican Republic site; redirect URI registered exactly as `ML_REDIRECT_URI`.
- [ ] (blocker) One real OAuth connection completed on production (`GET /api/ml/status` shows connected).
- [ ] (blocker) One real publication through the job queue end to end. Confirm the item category and attributes are valid for Mercado Libre RD (the code uses `MLC1384`, which looks like a Chile code) and that the token endpoint host works for token exchange AND refresh.
- [ ] Token refresh observed once (wait for an access token to expire, or edit `expires_at` for a test account).

## Application
- [ ] `npm test` is green on the commit being deployed (68/68 at last run).
- [ ] `/healthz` returns 200 and Railway health check is passing.
- [ ] Deploy logs show `ML Publisher escuchando en 0.0.0.0:<port>` and `[JobProcessor] Starting`.
- [ ] Decide what the web UI does: wire `public/index.html` to `POST /api/ml/publish` + `GET /api/ml/jobs/:id`, or keep it local-only. Fix `public/ml-oauth.js` (`/api/ml/connect` does not exist).
- [ ] Legal acceptance: decide whether the file-based global acceptance is acceptable for launch.
- [ ] Responsive check of the UI at 320, 375, 768, 1024, 1440 px (not part of the API test suite).

## Operations
- [ ] Someone owns monitoring: Railway alerts or an uptime check on `/healthz`.
- [ ] Rollback path known (redeploy previous Railway deployment).
- [ ] Support contact / WhatsApp for users documented.
