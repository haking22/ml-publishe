#!/usr/bin/env node
/**
 * Migrate legacy JSON data (data/users.json, data/inventory.json) to PostgreSQL.
 *
 * Usage:
 *   node scripts/db/migrate-from-json.js [--dry-run] [--users FILE] [--inventory FILE]
 *
 * Safety:
 *  - Source files are only read, never modified.
 *  - Everything runs in ONE transaction; any error rolls back all changes.
 *  - --dry-run runs the full migration and always rolls back.
 *  - Idempotent: existing users and inventory rows are never overwritten.
 *  - Validation errors abort before the database is touched.
 *  - Password hashes are copied as-is (same `scrypt:salt:hash` format as src/backend/auth.js).
 *  - Run `npm run migrate` first so the schema (incl. users.phone) exists.
 */
const fs = require('node:fs');
const path = require('node:path');

const HASH_RE = /^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$/;

function readJson(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    throw new Error(`No se pudo leer ${file}: ${err.message}`);
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Error(`JSON inválido en ${file}: ${err.message}`);
  }
}

const isObject = v => v && typeof v === 'object' && !Array.isArray(v);
const text = (v, max) => (v == null || v === '' ? null : String(v).slice(0, max));

/** Validate and normalise. Returns { users, inventory, errors, warnings }. */
function validate(usersJson, inventoryJson) {
  const errors = [], warnings = [];
  const users = [], inventory = [];
  const names = new Set();

  if (!isObject(usersJson)) errors.push('users.json debe ser un objeto { usuario: {...} }');
  if (!isObject(inventoryJson)) errors.push('inventory.json debe ser un objeto { usuario: { id: {...} } }');
  if (errors.length) return { users, inventory, errors, warnings };

  for (const [rawName, u] of Object.entries(usersJson)) {
    const username = rawName.trim().toLowerCase();
    if (!username || username.length > 255) { errors.push(`Usuario inválido: "${rawName}"`); continue; }
    if (names.has(username)) { errors.push(`Usuario duplicado (sin distinguir mayúsculas): "${rawName}"`); continue; }
    names.add(username);
    if (!isObject(u)) { errors.push(`Usuario "${username}": registro inválido`); continue; }
    if (!HASH_RE.test(String(u.password || ''))) { errors.push(`Usuario "${username}": password no tiene formato scrypt:salt:hash`); continue; }
    users.push({
      username,
      passwordHash: u.password,
      phone: text(u.phone, 20),
      whatsapp: text(u.whatsapp, 20),
    });
  }

  for (const [rawName, items] of Object.entries(inventoryJson)) {
    const username = rawName.trim().toLowerCase();
    if (!names.has(username)) { warnings.push(`Inventario de "${rawName}" omitido: no existe en users.json`); continue; }
    if (!isObject(items)) { errors.push(`Inventario de "${username}": debe ser un objeto`); continue; }
    for (const [propertyId, item] of Object.entries(items)) {
      if (!propertyId || propertyId.length > 255) { errors.push(`Inventario "${username}": id inválido "${propertyId}"`); continue; }
      if (!isObject(item)) { errors.push(`Inventario "${username}/${propertyId}": registro inválido`); continue; }
      let publishedAt = null;
      if (item.publishedAt != null) {
        publishedAt = new Date(item.publishedAt);
        if (Number.isNaN(publishedAt.getTime())) { errors.push(`Inventario "${username}/${propertyId}": publishedAt inválido`); continue; }
      }
      if (!item.title) warnings.push(`Inventario "${username}/${propertyId}": sin título`);
      inventory.push({
        username,
        propertyId: String(propertyId),
        title: text(item.title, 500),
        sourceUrl: text(item.sourceUrl, 100000),
        mlUrl: text(item.mlUrl, 100000),
        publishedAt,
      });
    }
  }
  return { users, inventory, errors, warnings };
}

/**
 * Run the migration on a connected pg client (or pool client).
 * Caller owns the client; this function owns the transaction.
 */
async function migrateData(client, usersJson, inventoryJson, { dryRun = false, log = () => {} } = {}) {
  const { users, inventory, errors, warnings } = validate(usersJson, inventoryJson);
  warnings.forEach(w => log(`  aviso: ${w}`));
  if (errors.length) {
    const err = new Error(`Validación falló (${errors.length} errores):\n  - ${errors.join('\n  - ')}`);
    err.validation = errors;
    throw err;
  }

  const stats = { usersInserted: 0, usersSkipped: 0, inventoryInserted: 0, inventorySkipped: 0, warnings: warnings.length, dryRun };
  await client.query('BEGIN');
  try {
    const ids = new Map();
    for (const u of users) {
      const ins = await client.query(
        `INSERT INTO users (username, password_hash, phone, whatsapp)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (username) DO NOTHING
         RETURNING id`,
        [u.username, u.passwordHash, u.phone, u.whatsapp]
      );
      if (ins.rows[0]) {
        ids.set(u.username, ins.rows[0].id);
        stats.usersInserted++;
      } else {
        const existing = await client.query('SELECT id FROM users WHERE username = $1', [u.username]);
        ids.set(u.username, existing.rows[0].id);
        stats.usersSkipped++;
      }
    }

    for (const i of inventory) {
      const ins = await client.query(
        `INSERT INTO inventory (user_id, property_id, title, source_url, ml_url, published_at, updated_at, synced_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (user_id, property_id) DO NOTHING
         RETURNING id`,
        [ids.get(i.username), i.propertyId, i.title, i.sourceUrl, i.mlUrl, i.publishedAt, i.publishedAt || new Date(), new Date()]
      );
      if (ins.rows[0]) stats.inventoryInserted++; else stats.inventorySkipped++;
    }

    // Post-condition: every expected row must now exist.
    let present = 0;
    for (const id of ids.values()) {
      const r = await client.query('SELECT COUNT(*)::int AS n FROM inventory WHERE user_id = $1', [id]);
      present += r.rows[0].n;
    }
    if (present < inventory.length) {
      throw new Error(`Verificación falló: se esperaban al menos ${inventory.length} filas de inventario y hay ${present}`);
    }

    await client.query(dryRun ? 'ROLLBACK' : 'COMMIT');
    return stats;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  }
}

function parseArgs(argv) {
  const root = path.join(__dirname, '..', '..', 'data');
  const opts = { dryRun: false, users: path.join(root, 'users.json'), inventory: path.join(root, 'inventory.json') };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--dry-run') opts.dryRun = true;
    else if (argv[i] === '--users') opts.users = argv[++i];
    else if (argv[i] === '--inventory') opts.inventory = argv[++i];
    else throw new Error(`Argumento desconocido: ${argv[i]}`);
  }
  return opts;
}

async function main() {
  require('dotenv').config({ quiet: true, path: path.join(__dirname, '..', '..', '.env') });
  const { Pool } = require('pg');
  const opts = parseArgs(process.argv.slice(2));
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL no está configurada');

  const usersJson = readJson(opts.users);
  const inventoryJson = readJson(opts.inventory);

  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
  });
  const client = await pool.connect();
  try {
    console.log(opts.dryRun ? 'Migración (DRY RUN, no se guardará nada)...' : 'Migrando JSON a PostgreSQL...');
    const stats = await migrateData(client, usersJson, inventoryJson, { dryRun: opts.dryRun, log: console.log });
    console.log('Resultado:', JSON.stringify(stats));
    if (opts.dryRun) console.log('Dry run completo: sin cambios en la base de datos.');
  } finally {
    client.release();
    await pool.end();
  }
}

if (require.main === module) {
  main().catch(err => {
    console.error('ERROR:', err.message);
    process.exit(1);
  });
}

module.exports = { validate, migrateData, parseArgs };
