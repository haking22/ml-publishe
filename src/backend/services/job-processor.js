const db = require('../db');
const ml = require('./mercado-libre');
const auth = require('../auth');
const registry = require('../registry');

const LOCK_TIMEOUT_MS = 30000;
const RETRY_LIMIT = 3;

async function processJobs() {
  console.log('[JobProcessor] Starting job processing...');

  while (true) {
    try {
      const job = await acquirePendingJob();
      if (!job) {
        await delay(5000);
        continue;
      }

      await processJob(job);
    } catch (err) {
      console.error('[JobProcessor] Error in main loop:', err.message);
      await delay(5000);
    }
  }
}

async function acquirePendingJob() {
  try {
    const result = await db.query(
      `UPDATE publishing_jobs
       SET locked_at = CURRENT_TIMESTAMP
       WHERE id = (
         SELECT id FROM publishing_jobs
         WHERE status = 'pending'
         AND (locked_at IS NULL OR locked_at < NOW() - INTERVAL '30 seconds')
         AND attempts < $1
         ORDER BY created_at ASC
         LIMIT 1
         FOR UPDATE
       )
       RETURNING *`,
      [RETRY_LIMIT]
    );
    return result.rows[0] || null;
  } catch (err) {
    console.error('[JobProcessor] Error acquiring job:', err.message);
    return null;
  }
}

async function processJob(job) {
  console.log(`[JobProcessor] Processing job ${job.id} for user ${job.user_id}`);

  try {
    let mlAccount = await auth.getMlAccount(job.user_id);
    if (!mlAccount) {
      throw new Error('Usuario no tiene cuenta de Mercado Libre conectada');
    }
    mlAccount = await ensureFreshToken(job.user_id, mlAccount);

    const propertyUrl = job.property_url;
    const scraper = require('./scraper');
    const property = await scraper.scrapeProperty(propertyUrl);

    // ml.publishItem builds the Mercado Libre payload from the scraped property itself.
    const publishResult = await ml.publishItem(property, mlAccount.accessToken);

    await registry.markPublished(
      job.user_id,
      property.id,
      property.title,
      propertyUrl,
      publishResult.permalink,
      publishResult.id
    );

    await registry.updateJobStatus(job.id, 'completed', publishResult, null);
    console.log(`[JobProcessor] Job ${job.id} completed`);
  } catch (err) {
    console.error(`[JobProcessor] Job ${job.id} error:`, err.message);

    const nextAttempt = job.attempts + 1;
    if (nextAttempt >= RETRY_LIMIT) {
      await registry.updateJobStatus(job.id, 'failed', null, err.message);
    } else {
      await db.query(
        'UPDATE publishing_jobs SET attempts = $1, locked_at = NULL WHERE id = $2',
        [nextAttempt, job.id]
      );
    }
  }
}

const REFRESH_MARGIN_MS = 60 * 1000;

/** Refresh the ML access token when it is expired or about to expire. */
async function ensureFreshToken(userId, account) {
  const expiresAt = account.expiresAt ? new Date(account.expiresAt).getTime() : 0;
  if (expiresAt - Date.now() > REFRESH_MARGIN_MS) return account;
  if (!account.refreshToken) throw new Error('Token de Mercado Libre expirado y sin refresh token; reconecta la cuenta');
  const t = await ml.refreshAccessToken(account.refreshToken);
  if (!t?.access_token) throw new Error('No se pudo renovar el token de Mercado Libre; reconecta la cuenta');
  await auth.saveMlAccount(userId, account.mlUserId, t.access_token, t.refresh_token || account.refreshToken, t.expires_in);
  return { ...account, accessToken: t.access_token, refreshToken: t.refresh_token || account.refreshToken };
}

function delay(ms) {
  return new Promise(r => setTimeout(r, ms));
}

module.exports = {
  processJobs,
  acquirePendingJob,
  processJob,
  ensureFreshToken,
};
