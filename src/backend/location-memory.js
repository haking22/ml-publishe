const db = require('./db');

// Locations the user fixed by hand, keyed by Plusval's sector and city, so the next property there needs no help.
const normalize = text => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const keyOf = ({ sector, city } = {}) => `${normalize(sector)}|${normalize(city)}`;

async function findLearnedLocation(location) {
  if (!location || (!location.sector && !location.city)) return null;
  const { rows } = await db.query(
    'SELECT address, state, city, neighborhood FROM learned_locations WHERE location_key = $1',
    [keyOf(location)]
  );
  return rows[0] || null;
}

// `found` is what the Mercado Libre form held when the user's fix went through. Empty parts keep what was learned before.
async function learnLocation(location, found, userId, propertyId) {
  const clean = value => (typeof value === 'string' && value.trim() ? value.trim().slice(0, 300) : null);
  const learned = { address: clean(found?.address), state: clean(found?.state), city: clean(found?.city), neighborhood: clean(found?.neighborhood) };
  if (!location || !Object.values(learned).some(Boolean)) return false;
  await db.query(
    `INSERT INTO learned_locations (location_key, plusval_sector, plusval_city, address, state, city, neighborhood, learned_from_user, learned_from_property)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (location_key) DO UPDATE SET
       address = COALESCE(EXCLUDED.address, learned_locations.address),
       state = COALESCE(EXCLUDED.state, learned_locations.state),
       city = COALESCE(EXCLUDED.city, learned_locations.city),
       neighborhood = COALESCE(EXCLUDED.neighborhood, learned_locations.neighborhood),
       learned_from_user = EXCLUDED.learned_from_user,
       learned_from_property = EXCLUDED.learned_from_property,
       updated_at = NOW()`,
    [keyOf(location), location.sector || null, location.city || null, learned.address, learned.state, learned.city, learned.neighborhood,
      userId || null, propertyId == null ? null : String(propertyId)]
  );
  return true;
}

async function countUse(location) {
  await db.query('UPDATE learned_locations SET uses = uses + 1 WHERE location_key = $1', [keyOf(location)]);
}

module.exports = { findLearnedLocation, learnLocation, countUse, keyOf };
