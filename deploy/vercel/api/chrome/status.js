const guard = require('../../lib/guard');

module.exports = guard((req, res) => res.json({ open: false, loggedIn: false, hosted: true }));
