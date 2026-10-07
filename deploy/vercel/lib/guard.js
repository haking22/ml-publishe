const { currentUser } = require('./auth');

// Wraps a function so it only runs for a signed-in user.
module.exports = handler => async (req, res) => {
  if (!currentUser(req)) return res.status(401).json({ error: 'Inicia sesión para continuar' });
  return handler(req, res);
};
