# Deployment guide (Railway)

Status: code is ready to deploy; **nothing has been deployed or tested against real Mercado Libre yet**. Follow PRELAUNCH_CHECKLIST.md before opening it to users.

## 1. Prerequisites

- Node 22.13+ (`engines` in package.json; Railway reads it).
- A Mercado Libre developer app (https://developers.mercadolibre.com.do) with the redirect URL you will use in production.
- A GitHub repo connected to Railway. **Rotate and remove secrets first**: `.env.web` is tracked in git and contains credentials; run `git rm --cached .env.web`, rotate every value in it, and treat the old ones as leaked (they are in git history).

## 2. Create the Railway project

1. New project, deploy from the GitHub repo.
2. Add the **PostgreSQL** plugin. Railway provides `DATABASE_URL`; reference it from the app service (`${{Postgres.DATABASE_URL}}`).
3. `railway.json` (in the repo) already sets: start `npm start`, health check `/healthz`, pre-deploy `npm run migrate` (idempotent). Verify Railway picked these up under Settings > Deploy; if your plan ignores `preDeployCommand`, run `npm run migrate` once from the Railway shell.
4. Generate a public domain for the service.

## 3. Environment variables

| Variable | Required | Description |
|----------|----------|-------------|
| `DATABASE_URL` | yes | PostgreSQL URL (from the Railway plugin). With `NODE_ENV=production` the pool uses SSL with `rejectUnauthorized: false`. If you hit an SSL error on the internal URL, try the public URL. |
| `NODE_ENV` | yes | `production` |
| `SESSION_SECRET` | yes | At least 32 chars. `openssl rand -hex 32`. Changing it logs everyone out. |
| `ENCRYPTION_KEY` | yes | Base64 of exactly 32 bytes. `openssl rand -base64 32`. **Back it up**: without it stored ML tokens cannot be decrypted. |
| `ML_CLIENT_ID` | yes | Mercado Libre app id |
| `ML_CLIENT_SECRET` | yes | Mercado Libre secret |
| `ML_REDIRECT_URI` | yes | `https://<your-domain>/api/auth/callback`, must match the app config in Mercado Libre exactly |
| `CORS_ORIGINS` | no | Comma separated origins allowed to call the API with cookies. Leave empty when the UI is served by this same service. |
| `HOST` | no | Default `0.0.0.0`. |
| `PORT` | no | Injected by Railway. |
| `SELLER_PHONE` | no | Legacy Chrome flow only. |

Legacy/unused: `JWT_SECRET`, `ML_APP_ID`, `ML_SECRET_KEY`, `APP_USER`, `APP_PASSWORD_HASH` (old names; the code reads `ML_CLIENT_ID` / `ML_CLIENT_SECRET` and the database).

## 4. First data load

From a machine with the repo and `data/*.json` (your Mac), pointing at the Railway database (use the **public** connection string, only for this step):

```
DATABASE_URL='postgresql://...' NODE_ENV=production npm run migrate         # schema, normally done by pre-deploy
DATABASE_URL='postgresql://...' NODE_ENV=production npm run migrate:json -- --dry-run
DATABASE_URL='postgresql://...' NODE_ENV=production npm run migrate:json
```
`migrate:json` reads `.env` first, but a `DATABASE_URL` already exported in your shell is not overridden by it. Passwords carry over (same hash format). All three current users share one identical password hash, so have each user change it:
```
DATABASE_URL=... npm run set-user-password -- <username>
```

## 5. Verify the deployment

```
curl https://<domain>/healthz            # {"ok":true}
curl -i https://<domain>/api/session     # 401
```
Then log in through the browser, connect Mercado Libre (OAuth round trip), queue one real publication and watch `GET /api/ml/jobs/<id>`.

## 6. Operations

- **Logs**: Railway dashboard. Job processor logs are prefixed `[JobProcessor]`.
- **Stuck jobs**: a job stays `pending` with `attempts` < 3 and is retried; after 3 failures it is `failed` with `error_message`. To retry: `UPDATE publishing_jobs SET status='pending', attempts=0, locked_at=NULL WHERE id=...`.
- **Rollback**: redeploy the previous deployment in Railway. Migrations are additive (`IF NOT EXISTS`, new columns), so older code keeps working.
- **Backups**: enable Railway Postgres backups; additionally keep the original `data/*.json` and a copy of `ENCRYPTION_KEY`.
- **Local sync**: see SYNC.md.

## 7. Known limitations at launch

- The browser UI still drives the old Chrome-automation flow; the job queue is reachable through the API only (`POST /api/ml/publish`, `GET /api/ml/jobs`). Chrome-based routes cannot work on Railway (no Chrome).
- Legal acceptance is stored in a local file (`data/legal-acceptance.json`) which is lost on redeploy and is global, not per user.
- Login lockout counters are per process (fine for one instance; do not scale horizontally without moving them to the DB).
- Mercado Libre publish payload (category, attributes) and token endpoints were never exercised against the real API.
