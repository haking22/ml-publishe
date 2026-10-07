// Acceptance is stored in the visitor's browser on the web version; the server has no persistent disk.
const guard = require('../lib/guard');

module.exports = guard((req, res) => res.json({ version: '1.0', accepted: false, hosted: true }));
