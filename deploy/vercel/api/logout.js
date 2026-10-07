const { logoutCookie } = require('../lib/auth');

module.exports = (req, res) => {
  res.setHeader('Set-Cookie', logoutCookie(req));
  res.json({ ok: true });
};
