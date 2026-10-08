const db = require('./db');

/**
 * Get all published properties for a user
 */
async function getUserInventory(userId) {
  try {
    const result = await db.query(
      'SELECT * FROM inventory WHERE user_id = $1 AND deleted_at IS NULL ORDER BY published_at DESC',
      [userId]
    );
    return result.rows;
  } catch (err) {
    console.error('Get inventory error:', err.message);
    return [];
  }
}

/**
 * Check if property is already published by user
 */
async function isPublishedByUser(propertyId, userId) {
  try {
    const result = await db.query(
      'SELECT 1 FROM inventory WHERE user_id = $1 AND property_id = $2 AND deleted_at IS NULL',
      [userId, propertyId]
    );
    return result.rows.length > 0;
  } catch (err) {
    console.error('Check published error:', err.message);
    return false;
  }
}

/**
 * Record a published property in inventory
 */
async function markPublished(userId, propertyId, title, sourceUrl, mlUrl, mlItemId = null) {
  try {
    // JS-generated timestamps (not CURRENT_TIMESTAMP) so they compare correctly with
    // client timestamps in the sync service. synced_at lets other devices pull this change.
    const now = new Date();
    await db.query(
      `INSERT INTO inventory (user_id, property_id, title, source_url, ml_url, ml_item_id, published_at, updated_at, synced_at, deleted_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $7, NULL)
       ON CONFLICT (user_id, property_id) DO UPDATE SET
       title = $3, source_url = $4, ml_url = $5, ml_item_id = $6, published_at = $7, updated_at = $7, synced_at = $7, deleted_at = NULL`,
      [userId, propertyId, title, sourceUrl, mlUrl, mlItemId, now]
    );
    return true;
  } catch (err) {
    console.error('Mark published error:', err.message);
    return false;
  }
}

/**
 * Create a publishing job (replaces busy flag)
 * Jobs are processed asynchronously by the Mac worker
 */
async function createPublishingJob(userId, propertyUrl) {
  try {
    const result = await db.query(
      'INSERT INTO publishing_jobs (user_id, property_url, status) VALUES ($1, $2, $3) RETURNING id',
      [userId, propertyUrl, 'pending']
    );
    return { ok: true, jobId: result.rows[0].id };
  } catch (err) {
    console.error('Create job error:', err.message);
    return { ok: false, error: 'Error creando trabajo' };
  }
}

/**
 * Get pending jobs for Mac worker to process
 */
async function getPendingJobs() {
  try {
    const result = await db.query(
      'SELECT id, user_id, property_url FROM publishing_jobs WHERE status = $1 ORDER BY created_at ASC LIMIT 10',
      ['pending']
    );
    return result.rows;
  } catch (err) {
    console.error('Get pending jobs error:', err.message);
    return [];
  }
}

/**
 * Update job status (pending → processing → completed/failed)
 */
async function updateJobStatus(jobId, status, result = null, errorMessage = null) {
  try {
    // Explicit casts: PostgreSQL cannot infer one type for $1 when it is both assigned and used in IN (...).
    await db.query(
      `UPDATE publishing_jobs
       SET status = $1::varchar, result = $2::jsonb, error_message = $3::text,
           started_at = COALESCE(started_at, CURRENT_TIMESTAMP),
           completed_at = CASE WHEN $1::varchar IN ('completed', 'failed') THEN CURRENT_TIMESTAMP ELSE NULL END
       WHERE id = $4`,
      [status, result ? JSON.stringify(result) : null, errorMessage, jobId]
    );
    return true;
  } catch (err) {
    console.error('Update job status error:', err.message);
    return false;
  }
}

/**
 * Jobs belonging to a user (never other users' jobs).
 */
async function getUserJob(userId, jobId) {
  const result = await db.query(
    'SELECT id, property_url, status, error_message, result, attempts, created_at, completed_at FROM publishing_jobs WHERE id = $1 AND user_id = $2',
    [jobId, userId]
  );
  return result.rows[0] || null;
}

async function listUserJobs(userId, limit = 50) {
  const result = await db.query(
    'SELECT id, property_url, status, error_message, result, attempts, created_at, completed_at FROM publishing_jobs WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2',
    [userId, limit]
  );
  return result.rows;
}

module.exports = {
  getUserJob,
  listUserJobs,
  getUserInventory,
  isPublishedByUser,
  markPublished,
  createPublishingJob,
  getPendingJobs,
  updateJobStatus
};
