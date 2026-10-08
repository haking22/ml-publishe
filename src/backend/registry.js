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
    await db.query(
      `INSERT INTO inventory (user_id, property_id, title, source_url, ml_url, ml_item_id, published_at)
       VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP)
       ON CONFLICT (user_id, property_id) DO UPDATE SET
       ml_url = $5, ml_item_id = $6, published_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP`,
      [userId, propertyId, title, sourceUrl, mlUrl, mlItemId]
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
    await db.query(
      `UPDATE publishing_jobs
       SET status = $1, result = $2, error_message = $3,
           started_at = CASE WHEN status = $4 THEN CURRENT_TIMESTAMP ELSE started_at END,
           completed_at = CASE WHEN $1 IN ('completed', 'failed') THEN CURRENT_TIMESTAMP ELSE NULL END
       WHERE id = $5`,
      [status, result ? JSON.stringify(result) : null, errorMessage, 'pending', jobId]
    );
    return true;
  } catch (err) {
    console.error('Update job status error:', err.message);
    return false;
  }
}

module.exports = {
  getUserInventory,
  isPublishedByUser,
  markPublished,
  createPublishingJob,
  getPendingJobs,
  updateJobStatus
};
