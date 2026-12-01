const db = require('./db');

// Keeps a row for every failed publication until the same property is published later.
async function recordError(userId, batchId, propertyId, stage, message) {
  await db.query(
    `INSERT INTO publish_errors (user_id, batch_id, property_id, stage, message)
     VALUES ($1, $2, $3, $4, $5)`,
    [userId, batchId, String(propertyId), stage || null, message]
  );
}

async function resolveErrors(userId, propertyId) {
  await db.query(
    `UPDATE publish_errors SET status = 'resuelto', resolved_at = NOW()
     WHERE user_id = $1 AND property_id = $2 AND status = 'abierto'`,
    [userId, String(propertyId)]
  );
}

module.exports = { recordError, resolveErrors };
