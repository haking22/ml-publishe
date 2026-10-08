/**
 * Bidirectional inventory sync between a local client (Mac JSON inventory) and the web DB.
 *
 * Conflict resolution: last-writer-wins on `updated_at` (the client's timestamp is
 * stored as-is so every device converges to the same value). Ties go to the server.
 * Deletes are soft (`deleted_at`) and compete by the same timestamp, so a newer
 * edit beats an older delete and vice versa.
 *
 * Pull cursor: `synced_at` is always the SERVER clock at write time, so a device with
 * a skewed clock can never cause another device to miss a change.
 */
const db = require('../db');

const MAX_ITEMS = 500;
const CURSOR_OVERLAP_MS = 5000;
const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;
const URL_RE = /^https?:\/\//i;

function isoOrNull(d) {
  return d ? new Date(d).toISOString() : null;
}

function serialize(row) {
  return {
    propertyId: row.property_id,
    title: row.title,
    sourceUrl: row.source_url,
    mlUrl: row.ml_url,
    mlItemId: row.ml_item_id,
    publishedAt: isoOrNull(row.published_at),
    updatedAt: isoOrNull(row.updated_at),
    deleted: !!row.deleted_at,
  };
}

function str(v, max, field, errors, label) {
  if (v == null || v === '') return null;
  if (typeof v !== 'string' || v.length > max) { errors.push(`${label}: ${field} inválido`); return null; }
  return v;
}

/** Validate one client item. Returns { item } or { error }. */
function validateItem(raw, index, now = Date.now()) {
  const label = `items[${index}]`;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: `${label}: debe ser un objeto` };
  const id = raw.propertyId;
  if (typeof id !== 'string' || !id.trim() || id.length > 255) return { error: `${label}: propertyId inválido` };

  const updatedAt = new Date(raw.updatedAt);
  if (raw.updatedAt == null || Number.isNaN(updatedAt.getTime())) return { error: `${label}: updatedAt inválido` };
  if (updatedAt.getTime() > now + MAX_FUTURE_SKEW_MS) return { error: `${label}: updatedAt está en el futuro` };

  let publishedAt = null;
  if (raw.publishedAt != null) {
    publishedAt = new Date(raw.publishedAt);
    if (Number.isNaN(publishedAt.getTime())) return { error: `${label}: publishedAt inválido` };
  }

  const errors = [];
  const title = str(raw.title, 500, 'title', errors, label);
  const sourceUrl = str(raw.sourceUrl, 2000, 'sourceUrl', errors, label);
  const mlUrl = str(raw.mlUrl, 2000, 'mlUrl', errors, label);
  const mlItemId = str(raw.mlItemId, 255, 'mlItemId', errors, label);
  for (const [name, v] of [['sourceUrl', sourceUrl], ['mlUrl', mlUrl]]) {
    if (v && !URL_RE.test(v)) errors.push(`${label}: ${name} debe ser http(s)`);
  }
  if (errors.length) return { error: errors[0] };

  return { item: { propertyId: id.trim(), title, sourceUrl, mlUrl, mlItemId, publishedAt, updatedAt, deleted: raw.deleted === true } };
}

/**
 * @param {number} userId  authenticated user (never taken from the request body)
 * @param {{items?: object[], since?: string|null}} payload
 * @returns {Promise<{applied: string[], conflicts: object[], rejected: object[], serverItems: object[], serverTime: string}>}
 */
async function syncInventory(userId, payload = {}) {
  const items = payload.items ?? [];
  if (!Array.isArray(items)) throw badRequest('items debe ser un arreglo');
  if (items.length > MAX_ITEMS) throw badRequest(`Máximo ${MAX_ITEMS} items por sincronización`);

  let since = null;
  if (payload.since != null) {
    since = new Date(payload.since);
    if (Number.isNaN(since.getTime())) throw badRequest('since inválido');
  }

  const now = Date.now();
  const valid = [], rejected = [];
  const seen = new Set();
  items.forEach((raw, i) => {
    const r = validateItem(raw, i, now);
    if (r.error) return rejected.push({ index: i, propertyId: raw?.propertyId ?? null, error: r.error });
    if (seen.has(r.item.propertyId)) return rejected.push({ index: i, propertyId: r.item.propertyId, error: `items[${i}]: propertyId duplicado en la solicitud` });
    seen.add(r.item.propertyId);
    valid.push(r.item);
  });

  const client = await db.connect();
  const applied = [], conflicts = [];
  const serverTime = new Date();
  try {
    await client.query('BEGIN');
    for (const item of valid) {
      const existing = (await client.query(
        'SELECT * FROM inventory WHERE user_id = $1 AND property_id = $2 FOR UPDATE',
        [userId, item.propertyId]
      )).rows[0];

      if (existing && existing.updated_at && new Date(existing.updated_at) >= item.updatedAt) {
        // Server is newer or equal. Identical timestamps count as already in sync.
        if (new Date(existing.updated_at).getTime() !== item.updatedAt.getTime()) {
          conflicts.push({ propertyId: item.propertyId, winner: 'server', server: serialize(existing) });
        }
        continue;
      }

      const deletedAt = item.deleted ? item.updatedAt : null;
      if (existing) {
        await client.query(
          `UPDATE inventory SET title = $3, source_url = $4, ml_url = $5, ml_item_id = $6,
             published_at = $7, updated_at = $8, deleted_at = $9, synced_at = $10
           WHERE user_id = $1 AND property_id = $2`,
          [userId, item.propertyId, item.title, item.sourceUrl, item.mlUrl, item.mlItemId, item.publishedAt, item.updatedAt, deletedAt, serverTime]
        );
      } else {
        await client.query(
          `INSERT INTO inventory (user_id, property_id, title, source_url, ml_url, ml_item_id, published_at, updated_at, deleted_at, synced_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [userId, item.propertyId, item.title, item.sourceUrl, item.mlUrl, item.mlItemId, item.publishedAt, item.updatedAt, deletedAt, serverTime]
        );
      }
      applied.push(item.propertyId);
    }

    // Pull: everything written since the client's cursor, except what it just sent.
    const pulled = since
      ? await client.query('SELECT * FROM inventory WHERE user_id = $1 AND synced_at > $2 ORDER BY synced_at', [userId, since])
      : await client.query('SELECT * FROM inventory WHERE user_id = $1 ORDER BY synced_at', [userId]);
    const appliedSet = new Set(applied);
    const conflictSet = new Set(conflicts.map(c => c.propertyId));
    const serverItems = pulled.rows
      .filter(r => !appliedSet.has(r.property_id) && !conflictSet.has(r.property_id))
      .map(serialize);

    await client.query('COMMIT');
    // cursor trails serverTime by CURSOR_OVERLAP_MS so a concurrent transaction that
    // committed after our snapshot is still picked up next time. Re-pulls are idempotent.
    const cursor = new Date(serverTime.getTime() - CURSOR_OVERLAP_MS).toISOString();
    return { applied, conflicts, rejected, serverItems, serverTime: serverTime.toISOString(), cursor };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

module.exports = { syncInventory, validateItem, serialize, MAX_ITEMS };
