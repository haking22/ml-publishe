# Phase 6: JSON to PostgreSQL migration

```
npm run migrate                       # schema (001_init, 002_add_phone)
npm run migrate:json -- --dry-run     # full run, always rolled back
npm run migrate:json                  # real run
```

Options: `--users FILE`, `--inventory FILE` (defaults: `data/users.json`, `data/inventory.json`).

| JSON | Table | Notes |
|------|-------|-------|
| `users.json` key | `users.username` | lower-cased, trimmed |
| `password` | `users.password_hash` | copied as-is; same `scrypt:salt:hash` format as `auth.js`, so existing passwords keep working |
| `phone`, `whatsapp` | `users.phone`, `users.whatsapp` | `phone` column added by `002_add_phone.sql` |
| `inventory.json[user][id]` | `inventory` | `title`, `sourceUrl`, `mlUrl`, `publishedAt`; `updated_at` = `publishedAt` so sync conflict resolution has a sane baseline |

Safety:
- Validation runs before any SQL (hash format, duplicates, dates, id lengths). Any error aborts with a list.
- One transaction: any failure, or `--dry-run`, rolls everything back.
- Idempotent: existing users/rows are skipped, never overwritten (verified against real PostgreSQL in `tests/phase8.test.js`).
- Inventory for users missing from `users.json` is skipped with a warning.
- Post-condition check: row counts must cover what was expected, otherwise rollback.
- Source JSON files are never modified. Keep them as backup.

Not migrated: `legal-acceptance.json` (global, not per user; the server still reads it from file) and `published.json` (legacy duplicate of inventory).

Security note: all three current users share one identical password hash (same password). Have each user change it after migration (`npm run set-password`, needs updating to the DB; see DEPLOYMENT.md).
