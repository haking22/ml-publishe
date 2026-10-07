const { scrapeProperty } = require('../lib/scraper');

const guard = require('../lib/guard');

module.exports = guard(async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Usa POST' });
  try {
    res.json({ property: await scrapeProperty(String(req.body?.url || '')) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
