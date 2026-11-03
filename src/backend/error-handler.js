// Last Express middleware. Routes throw plain Errors with a message written for the user ("Solo se admiten links
// de plusval.com.do"), so those stay 400 with their message. What is not the user's doing (a bug, the database,
// the network) is a 500 with a generic text: its detail goes to the console, never to the browser.
const INTERNAL_MESSAGE = 'Error interno. Intenta de nuevo en un momento.';

// body-parser errors carry a status and an English message; say them in Spanish.
const PARSER_MESSAGES = {
  'entity.too.large': 'La solicitud es demasiado grande.',
  'entity.parse.failed': 'La solicitud no es un JSON válido.',
  'encoding.unsupported': 'La codificación de la solicitud no es compatible.',
  'request.aborted': 'La solicitud se interrumpió.'
};

const isInternal = err =>
  err instanceof TypeError || err instanceof ReferenceError || err instanceof RangeError
  // pg errors carry a SQLSTATE `code` and a `severity`; Node system errors carry a string `code` (ECONNREFUSED...).
  || typeof err?.code === 'string' || err?.severity != null;

function statusOf(err) {
  const status = Number(err?.status ?? err?.statusCode);
  return status >= 400 && status < 600 ? status : null;
}

function errorHandler(err, req, res, next) {
  // Half the response is already out: a JSON body cannot be added. Express closes the connection.
  if (res.headersSent) return next(err);

  const status = statusOf(err);
  if (status && status < 500) {
    return res.status(status).json({ error: PARSER_MESSAGES[err.type] || err.message });
  }
  if (!status && !isInternal(err)) {
    return res.status(400).json({ error: err?.message || 'Solicitud inválida.' });
  }
  console.error(`[error] ${req.method} ${req.originalUrl}`, err);
  res.status(status || 500).json({ error: INTERNAL_MESSAGE });
}

module.exports = { errorHandler, INTERNAL_MESSAGE };
