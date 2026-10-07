const guard = require('../../lib/guard');

module.exports = guard((req, res) => res.status(501).json({ error: 'Abrir Chrome solo funciona en la app instalada en tu computadora' }));
