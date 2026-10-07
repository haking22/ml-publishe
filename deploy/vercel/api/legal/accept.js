const guard = require('../../lib/guard');

module.exports = guard((req, res) => {
  if (req.body?.version !== '1.0' || req.body?.accepted !== true) {
    return res.status(400).json({ error: 'Debes aceptar la versión vigente de los documentos legales' });
  }
  res.json({ accepted: true, acceptedAt: new Date().toISOString() });
});
