const { login } = require('../lib/auth');

module.exports = (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Usa POST' });
  const result = login(req, String(req.body?.user || ''), String(req.body?.password || ''));
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  res.setHeader('Set-Cookie', result.cookie);
  res.json({ ok: true });
};
