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
    const mlAccount = await auth.getMlAccount(job.user_id);
    if (!mlAccount) {
      throw new Error('Usuario no tiene cuenta de Mercado Libre conectada');
    }

    const propertyUrl = job.property_url;
    const scraper = require('./scraper');
    const property = await scraper.scrapeProperty(propertyUrl);

    const itemData = {
      title: property.title,
      category_id: 'MLC1384',
      price: property.price,
      currency_id: 'DOP',
      description: property.description,
      pictures: (property.images || []).map(url => ({ url })),
      location: {
        address_name: property.location?.address || '',
        city_name: property.location?.city || '',
        province_name: property.location?.province || '',
      },
      attributes: buildAttributes(property),
    };

    const publishResult = await ml.publishItem(itemData, mlAccount.accessToken);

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

function buildAttributes(property) {
  const attrs = [];
  if (property.bedrooms) {
    attrs.push({ id: 'BEDROOMS', value_name: String(property.bedrooms) });
  }
  if (property.bathrooms) {
    attrs.push({ id: 'BATHROOMS', value_name: String(property.bathrooms) });
  }
  if (property.parking) {
    attrs.push({ id: 'PARKING', value_name: String(property.parking) });
  }
  if (property.coveredArea) {
    attrs.push({ id: 'HOUSE_SIZE', value_name: String(property.coveredArea) });
  }
  return attrs;
}

function delay(ms) {
  return new Promise(r => setTimeout(r, ms));
}

module.exports = {
  processJobs,
};
