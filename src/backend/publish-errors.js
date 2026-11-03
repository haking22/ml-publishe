const db = require('./db');

const RESOLUTIONS = ['continuada', 'nuevo intento', 'publicada en lote', 'publicada a mano', 'descartada'];

// Keeps a row for every failed publication until the same property is published later.
// `where` is the place the publisher stopped (task and form tab), so the form can be continued after the batch.
async function recordError(userId, batchId, propertyId, stage, message, where = {}) {
  await db.query(
    `INSERT INTO publish_errors (user_id, batch_id, property_id, stage, message, title, resume_task, resume_form, choice, resume_fields)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [userId, batchId, String(propertyId), stage || null, message, where.title || null, where.task || null, where.form || null,
      where.choice ? JSON.stringify(where.choice) : null, Array.isArray(where.before) ? JSON.stringify(where.before) : null]
  );
}

// Closes every open error of the property and keeps how it was solved, so the report can learn from it.
async function resolveErrors(userId, propertyId, how = {}) {
  const resolution = RESOLUTIONS.includes(how.resolution) ? how.resolution : 'publicada en lote';
  await db.query(
    `UPDATE publish_errors SET status = 'resuelto', resolved_at = NOW(),
       resolution = $3, resolved_from_stage = $4, chosen_address = $5, resolution_note = $6, ml_url = $7
     WHERE user_id = $1 AND property_id = $2 AND status = 'abierto'`,
    [userId, String(propertyId), resolution, how.fromStage || null, how.chosenAddress || null, how.note || null, how.mlUrl || null]
  );
}

async function listOpenErrors(userId) {
  const { rows } = await db.query(
    `SELECT id, batch_id, property_id, stage, message, occurred_at
     FROM publish_errors WHERE user_id = $1 AND status = 'abierto'
     ORDER BY occurred_at`,
    [userId]
  );
  return rows;
}

// One entry per property still failing: its latest failure, where to continue it and how many times it failed.
async function listPendingErrors(userId) {
  const { rows } = await db.query(
    `SELECT DISTINCT ON (property_id) property_id, title, stage, message, resume_task, resume_form, resume_fields, choice, occurred_at,
       COUNT(*) OVER (PARTITION BY property_id) AS attempts
     FROM publish_errors WHERE user_id = $1 AND status = 'abierto'
     ORDER BY property_id, occurred_at DESC, id DESC`,
    [userId]
  );
  return rows
    .sort((a, b) => new Date(a.occurred_at) - new Date(b.occurred_at))
    .map(r => ({
      propertyId: r.property_id,
      title: r.title,
      stage: r.stage,
      message: r.message,
      resume: r.stage ? { stage: r.stage, task: r.resume_task || undefined, form: r.resume_form, ...(r.resume_fields ? { before: r.resume_fields } : {}) } : null,
      choice: r.choice || undefined,
      attempts: Number(r.attempts),
      occurredAt: r.occurred_at
    }));
}

module.exports = { recordError, resolveErrors, listOpenErrors, listPendingErrors, RESOLUTIONS };
