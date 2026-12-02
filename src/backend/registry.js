const db = require('./db');

let queue = Promise.resolve();

// Any Postgres advisory-lock key works as long as every process uses the same one.
const CHROME_LOCK_KEY = 4170311;

// Holds a Postgres advisory lock while fn runs, so a second server or the publicar-lista script waits its turn
// instead of driving the same Chrome at the same time. The lock lives in the database session: if a process
// dies, Postgres releases it on its own.
async function withChromeLock(fn) {
  const client = await db.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [CHROME_LOCK_KEY]);
  } catch (err) {
    client.release();
    throw err;
  }
  try {
    return await fn();
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [CHROME_LOCK_KEY]).catch(() => {});
    client.release();
  }
}

// Publishes, syncs and listing actions share one Chrome session, so they must not overlap: in this process
// (the queue) nor across processes (the advisory lock).
function exclusive(fn) {
  const run = queue.then(() => withChromeLock(fn));
  queue = run.catch(() => {});
  return run;
}

// Errors propagate on purpose: an unknown state must never look like "not published".

/**
 * Get all published properties for a user
 */
async function getUserInventory(userId) {
  const result = await db.query(
    'SELECT * FROM inventory WHERE user_id = $1 AND deleted_at IS NULL ORDER BY published_at DESC',
    [userId]
  );
  return result.rows;
}

/**
 * Check if property is already published by user
 */
async function isPublishedByUser(propertyId, userId) {
  const result = await db.query(
    'SELECT 1 FROM inventory WHERE user_id = $1 AND property_id = $2 AND deleted_at IS NULL',
    [userId, propertyId]
  );
  return result.rows.length > 0;
}

/**
 * Record a published property in inventory
 */
async function markPublished(userId, propertyId, title, sourceUrl, mlUrl, mlItemId = null) {
  const now = new Date();
  await db.query(
    `INSERT INTO inventory (user_id, property_id, title, source_url, ml_url, ml_item_id, published_at, updated_at, synced_at, deleted_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $7, NULL)
     ON CONFLICT (user_id, property_id) DO UPDATE SET
     title = $3, source_url = $4, ml_url = $5, ml_item_id = $6, published_at = $7, updated_at = $7, synced_at = $7, deleted_at = NULL,
     paused_at = NULL, ml_closed_at = NULL, plusval_status = NULL, last_validated_at = NULL`,
    [userId, propertyId, title, sourceUrl, mlUrl, mlItemId, now]
  );
  return true;
}


/**
 * Properties whose last check on Plusval is older than `days` (or never done), counted from publication.
 */
async function getDueForValidation(days = 30) {
  const result = await db.query(
    `SELECT user_id, property_id FROM inventory
     WHERE deleted_at IS NULL AND ml_closed_at IS NULL
       AND COALESCE(last_validated_at, published_at) <= NOW() - ($1 || ' days')::interval
     ORDER BY COALESCE(last_validated_at, published_at)`,
    [String(days)]
  );
  return result.rows;
}

async function getItem(userId, propertyId) {
  const result = await db.query(
    'SELECT * FROM inventory WHERE user_id = $1 AND property_id = $2 AND deleted_at IS NULL',
    [userId, String(propertyId)]
  );
  return result.rows[0] || null;
}

async function markValidation(userId, propertyId, status) {
  await db.query(
    'UPDATE inventory SET plusval_status = $3, last_validated_at = NOW(), updated_at = NOW() WHERE user_id = $1 AND property_id = $2',
    [userId, String(propertyId), status]
  );
}

async function markPaused(userId, propertyId) {
  await db.query('UPDATE inventory SET paused_at = NOW(), updated_at = NOW() WHERE user_id = $1 AND property_id = $2', [userId, String(propertyId)]);
}

// Reactivated on Mercado Libre: the listing is active again.
async function markReactivated(userId, propertyId) {
  await db.query('UPDATE inventory SET paused_at = NULL, updated_at = NOW() WHERE user_id = $1 AND property_id = $2', [userId, String(propertyId)]);
}

// Closing on Mercado Libre also removes it from the active inventory; republishing later restores it.
async function markClosed(userId, propertyId) {
  await db.query(
    'UPDATE inventory SET ml_closed_at = NOW(), deleted_at = NOW(), updated_at = NOW() WHERE user_id = $1 AND property_id = $2',
    [userId, String(propertyId)]
  );
}

/**
 * Every inventory row of the user, including the ones removed, so a sync never brings one back.
 */
async function getInventoryForSync(userId) {
  const result = await db.query(
    'SELECT property_id, ml_url, ml_item_id, deleted_at FROM inventory WHERE user_id = $1',
    [userId]
  );
  return result.rows;
}

/**
 * Insert-only: a row that already exists (active or removed) is left exactly as it is.
 * Returns true when a new row was added.
 */
async function insertIfMissing(userId, { property_id, title, source_url, ml_url, ml_item_id }) {
  const now = new Date();
  const result = await db.query(
    `INSERT INTO inventory (user_id, property_id, title, source_url, ml_url, ml_item_id, published_at, updated_at, synced_at, deleted_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $7, NULL)
     ON CONFLICT (user_id, property_id) DO NOTHING
     RETURNING property_id`,
    [userId, String(property_id), title, source_url, ml_url, ml_item_id, now]
  );
  return result.rowCount > 0;
}

// Plusval ids already read from listing descriptions, by Mercado Libre code.
async function getListingIds(userId) {
  const result = await db.query('SELECT ml_code, plusval_id FROM ml_listing_ids WHERE user_id = $1', [userId]);
  return new Map(result.rows.map(r => [r.ml_code, r.plusval_id]));
}

async function rememberListingId(userId, mlCode, plusvalId) {
  await db.query(
    `INSERT INTO ml_listing_ids (user_id, ml_code, plusval_id) VALUES ($1, $2, $3)
     ON CONFLICT (user_id, ml_code) DO UPDATE SET plusval_id = EXCLUDED.plusval_id, read_at = NOW()`,
    [userId, String(mlCode), String(plusvalId)]
  );
}

module.exports = {
  getListingIds,
  rememberListingId,
  getInventoryForSync,
  insertIfMissing,
  getDueForValidation,
  getItem,
  markValidation,
  markPaused,
  markReactivated,
  markClosed,
  exclusive,
  withChromeLock,
  getUserInventory,
  isPublishedByUser,
  markPublished
};
