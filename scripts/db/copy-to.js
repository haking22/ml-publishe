#!/usr/bin/env node
// Copia usuarios e inventario de la base local (DATABASE_URL del .env) a otra base.
// Uso: TARGET_DATABASE_URL='postgresql://...' npm run copiar-db
// La base destino debe tener el esquema creado antes (npm run migrate con su DATABASE_URL).
const path = require('node:path');
require('dotenv').config({ quiet: true, path: path.join(__dirname, '..', '..', '.env') });
const { Pool } = require('pg');

const source = process.env.DATABASE_URL;
const target = process.env.TARGET_DATABASE_URL;
if (!source || !target) {
  console.error('Faltan DATABASE_URL (en .env) o TARGET_DATABASE_URL (en tu terminal).');
  process.exit(1);
}
if (source === target) {
  console.error('El origen y el destino son la misma base. Detenido.');
  process.exit(1);
}

const from = new Pool({ connectionString: source });
const to = new Pool({ connectionString: target, ssl: { rejectUnauthorized: false } });

const USER_COLS = ['id', 'username', 'email', 'password_hash', 'whatsapp', 'phone', 'video_url', 'created_at', 'updated_at'];
const INV_COLS = ['user_id', 'property_id', 'title', 'source_url', 'ml_url', 'ml_item_id', 'published_at', 'synced_at', 'updated_at', 'deleted_at'];

async function copyRows(client, table, cols, rows, conflict) {
  for (const row of rows) {
    const params = cols.map(c => row[c] ?? null);
    const marks = cols.map((_, i) => `$${i + 1}`).join(', ');
    await client.query(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${marks}) ON CONFLICT ${conflict} DO NOTHING`, params);
  }
}

(async () => {
  const users = (await from.query(`SELECT ${USER_COLS.join(', ')} FROM users ORDER BY id`)).rows;
  const inventory = (await from.query(`SELECT ${INV_COLS.join(', ')} FROM inventory ORDER BY id`)).rows;
  console.log(`Origen: ${users.length} usuarios, ${inventory.length} propiedades.`);

  const client = await to.connect();
  try {
    await client.query('BEGIN');
    await copyRows(client, 'users', USER_COLS, users, '(id)');
    await copyRows(client, 'inventory', INV_COLS, inventory, '(user_id, property_id)');
    // Keep the id sequence ahead of the copied ids so new users do not collide.
    await client.query("SELECT setval(pg_get_serial_sequence('users', 'id'), COALESCE((SELECT MAX(id) FROM users), 1))");
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  const u = (await to.query('SELECT COUNT(*) FROM users')).rows[0].count;
  const i = (await to.query('SELECT COUNT(*) FROM inventory WHERE deleted_at IS NULL')).rows[0].count;
  console.log(`Destino: ${u} usuarios, ${i} propiedades activas.`);
})()
  .catch(err => { console.error('ERROR:', err.message); process.exitCode = 1; })
  .finally(() => Promise.all([from.end(), to.end()]));
