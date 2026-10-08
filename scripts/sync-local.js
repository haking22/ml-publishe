#!/usr/bin/env node
/**
 * Sync the local Mac inventory (data/inventory.json) with the web server.
 *
 *   SYNC_URL=https://your-app.up.railway.app SYNC_USER=luis22 SYNC_PASSWORD=... node scripts/sync-local.js
 *
 * Local items have no per-item updatedAt, so publishedAt is used as the timestamp and
 * a local `updatedAt` field (if present) wins. The cursor is kept in data/sync-state.json.
 * Only the logged-in user's section of inventory.json is touched.
 */
const fs = require('node:fs');
const path = require('node:path');

const DATA = path.join(__dirname, '..', 'data');

/** Local JSON section -> sync payload items. */
function toSyncItems(section) {
  return Object.entries(section || {}).map(([propertyId, i]) => ({
    propertyId,
    title: i.title,
    sourceUrl: i.sourceUrl,
    mlUrl: i.mlUrl,
    mlItemId: i.mlItemId,
    publishedAt: i.publishedAt,
    updatedAt: i.updatedAt || i.publishedAt || new Date(0).toISOString(),
    deleted: i.deleted === true,
  }));
}

/** Apply server items / server-won conflicts to the local section (pure). */
function mergeServer(section, serverItems) {
  const out = { ...section };
  for (const s of serverItems) {
    if (s.deleted) { delete out[s.propertyId]; continue; }
    out[s.propertyId] = { title: s.title, sourceUrl: s.sourceUrl, mlUrl: s.mlUrl, mlItemId: s.mlItemId, publishedAt: s.publishedAt, updatedAt: s.updatedAt };
  }
  return out;
}

async function main() {
  const { SYNC_URL, SYNC_USER, SYNC_PASSWORD } = process.env;
  if (!SYNC_URL || !SYNC_USER || !SYNC_PASSWORD) throw new Error('Define SYNC_URL, SYNC_USER y SYNC_PASSWORD');

  const invFile = path.join(DATA, 'inventory.json');
  const stateFile = path.join(DATA, 'sync-state.json');
  const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
  const inventory = read(invFile, {});
  const state = read(stateFile, {});

  const login = await fetch(`${SYNC_URL}/api/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ user: SYNC_USER, password: SYNC_PASSWORD }),
  });
  if (!login.ok) throw new Error(`Login falló (${login.status})`);
  const cookie = login.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');

  const res = await fetch(`${SYNC_URL}/api/sync/inventory`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ items: toSyncItems(inventory[SYNC_USER]), since: state[SYNC_USER] || null }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error || `Sync falló (${res.status})`);

  const incoming = [...body.serverItems, ...body.conflicts.map(c => c.server)];
  const backup = `${invFile}.bak`;
  if (fs.existsSync(invFile)) fs.copyFileSync(invFile, backup);
  inventory[SYNC_USER] = mergeServer(inventory[SYNC_USER], incoming);
  fs.writeFileSync(invFile, JSON.stringify(inventory, null, 2));
  state[SYNC_USER] = body.cursor;
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));

  console.log(`Enviados: ${body.applied.length}, recibidos: ${incoming.length}, conflictos (servidor gana): ${body.conflicts.length}, rechazados: ${body.rejected.length}`);
  body.rejected.forEach(r => console.warn('  rechazado:', r.error));
}

if (require.main === module) main().catch(e => { console.error('ERROR:', e.message); process.exit(1); });
module.exports = { toSyncItems, mergeServer };
