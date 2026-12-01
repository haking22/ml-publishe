const db = require('./db');

let queue = Promise.resolve();

// Publishes share one Chrome session, so they must not overlap.
function exclusive(fn) {
  const run = queue.then(() => fn());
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

module.exports = {
  getInventoryForSync,
  insertIfMissing,
  getDueForValidation,
  getItem,
  markValidation,
  markPaused,
  markReactivated,
  markClosed,
  exclusive,
  getUserInventory,
  isPublishedByUser,
  markPublished
};
