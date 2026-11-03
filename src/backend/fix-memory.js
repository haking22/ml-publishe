const db = require('./db');

// Fields the user changed by hand in Chrome to unlock a section, kept per Plusval property type,
// so the next property of that type gets the same choice before the user is asked.
const normalize = text => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const keyOf = (propertyType, fix) => [propertyType, fix.task, fix.kind, fix.label].map(normalize).join('|');

async function findLearnedFixes(propertyType) {
  const { rows } = await db.query(
    'SELECT task, field_kind AS kind, field_label AS label, value FROM learned_fixes WHERE property_type = $1 ORDER BY created_at',
    [String(propertyType || '')]
  );
  return rows;
}

// `fixes` are the fields the publisher saw change between the failure and the user's Continuar.
async function learnFixes(propertyType, fixes, userId, propertyId) {
  let learned = 0;
  for (const fix of fixes || []) {
    if (!fix?.task || !fix.kind || !fix.label || typeof fix.value !== 'string' || !fix.value) continue;
    await db.query(
      `INSERT INTO learned_fixes (fix_key, property_type, task, field_kind, field_label, value, learned_from_user, learned_from_property)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (fix_key) DO UPDATE SET value = EXCLUDED.value, field_label = EXCLUDED.field_label,
         learned_from_user = EXCLUDED.learned_from_user, learned_from_property = EXCLUDED.learned_from_property, updated_at = NOW()`,
      [keyOf(propertyType, fix), String(propertyType || ''), fix.task, fix.kind, fix.label.slice(0, 300), fix.value.slice(0, 300),
        userId || null, propertyId == null ? null : String(propertyId)]
    );
    learned++;
  }
  return learned;
}

async function countFixUses(propertyType, fixes) {
  for (const fix of fixes || []) {
    await db.query('UPDATE learned_fixes SET uses = uses + 1 WHERE fix_key = $1', [keyOf(propertyType, fix)]);
  }
}

module.exports = { findLearnedFixes, learnFixes, countFixUses, keyOf };
