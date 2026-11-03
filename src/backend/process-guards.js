// Safety net for failures that happen outside a request (a timer, a detached promise).
// Without it Node ends the process on the first unhandled rejection with only a stack trace.

// A rejected promise nobody awaited does not leave the process in a broken state: log it and keep serving,
// so a stray failure never cuts a batch that is publishing.
// An uncaught exception can: log it and exit so the host (Railway, a supervisor) starts a clean process.
function createProcessGuards({ log = console.error, exit = process.exit, exitDelayMs = 500 } = {}) {
  return {
    onUnhandledRejection(reason) {
      log('[proceso] Promesa rechazada sin capturar:', reason instanceof Error ? reason : new Error(String(reason)));
    },
    onUncaughtException(err) {
      log('[proceso] Excepción sin capturar; el servidor se reinicia:', err);
      // Time for the log to be written and open responses to finish.
      setTimeout(() => exit(1), exitDelayMs).unref();
    }
  };
}

function installProcessGuards(options) {
  const guards = createProcessGuards(options);
  process.on('unhandledRejection', guards.onUnhandledRejection);
  process.on('uncaughtException', guards.onUncaughtException);
  return guards;
}

module.exports = { createProcessGuards, installProcessGuards };
