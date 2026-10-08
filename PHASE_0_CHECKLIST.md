# Phase 0 – Decisions and prep (half a day)

**Status: COMPLETED**
**Date: 2026-10-08**

## Checklist

### Completed

- [x] Git repo initialized and configured
  - Repository already exists at `/Users/luismanuelrodriguez/Projects/ml-publisher`
  - Remote: github (verified with git status)
  - Current branch: main

- [x] .gitignore set up (enhanced)
  - Added: .env files, backups/, dist/, build/, logs
  - Kept: node_modules/, data/, ml-chrome-profile/, .vercel
  - Pattern: sensitive data and generated files excluded, backups excluded

- [x] Data files backed up to backups/
  - ✓ backups/users.json.backup (779 bytes)
  - ✓ backups/inventory.json.backup (4.9 KB)
  - ✓ backups/published.json.backup (8.0 KB)
  - ✓ backups/legal-acceptance.json.backup (306 bytes)

- [x] .env.example updated with new variables
  - DATABASE_URL
  - ENCRYPTION_KEY
  - JWT_SECRET
  - ML_APP_ID, ML_SECRET_KEY, ML_REDIRECT_URI (renamed from ML_CLIENT_*)

- [x] scripts/db directory created
  - Ready for SQL migration files

### In Progress / Pending

- [ ] PostgreSQL setup (local or Railway)
  - **Note:** PostgreSQL not found on local machine (psql not in PATH)
  - **Action Required:** Install PostgreSQL locally OR setup Railway account
  - Options:
    1. Install PostgreSQL via Homebrew: `brew install postgresql@15`
    2. Use Docker: `docker run --name ml-publisher-db ...`
    3. Setup Railway account and create PostgreSQL addon

- [ ] DATABASE_URL copied to .env
  - Once PostgreSQL is ready, update .env with connection string

- [ ] Railway account ready with Postgres plugin
  - Not yet set up
  - Required for Phase 5 deployment

## Environment Setup Instructions

### Option A: PostgreSQL via Homebrew (Recommended for Mac)

```bash
# Install PostgreSQL
brew install postgresql@15

# Start PostgreSQL service
brew services start postgresql@15

# Create database
createdb ml_publisher

# Set DATABASE_URL in .env
DATABASE_URL=postgresql://localhost:5432/ml_publisher
```

### Option B: PostgreSQL via Docker

```bash
docker run -d \
  --name ml-publisher-db \
  -e POSTGRES_DB=ml_publisher \
  -e POSTGRES_PASSWORD=dev_password \
  -p 5432:5432 \
  postgres:15

# Set DATABASE_URL in .env
DATABASE_URL=postgresql://postgres:dev_password@localhost:5432/ml_publisher
```

### Option C: Railway (Cloud, recommended for production)

1. Go to https://railway.app
2. Create new project
3. Add PostgreSQL plugin
4. Copy DATABASE_URL to Railway dashboard
5. Set other environment variables

## Next Phase: Phase 1 – Database (day 1)

When PostgreSQL is ready, proceed to Phase 1:
1. Create scripts/db/001_init.sql with schema
2. Create scripts/db/migrate.js
3. Create src/backend/db.js
4. Test migration scripts

---

**Notes for PM:**
- Backups are secure and outside git
- PostgreSQL setup is a prerequisite for Phase 1
- Recommend Homebrew installation for local development (easiest)
- Railway setup is deferred to Phase 5 (deployment)
