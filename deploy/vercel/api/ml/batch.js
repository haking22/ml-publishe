const guard = require('../../lib/guard');

module.exports = guard((req, res) => res.status(501).json({ error: 'Publicar en Mercado Libre solo funciona desde la app instalada en tu computadora' }));
