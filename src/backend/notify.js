const { execFile } = require('node:child_process');

const escapeAppleScript = text => String(text).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]+/g, ' ');

function buildNotificationScript(title, body) {
  return `display notification "${escapeAppleScript(body)}" with title "${escapeAppleScript(title)}"`;
}

function notifySystem(title, body) {
  if (process.platform !== 'darwin') return;
  execFile('osascript', ['-e', buildNotificationScript(title, body)], err => {
    if (err) console.error('Notificación del sistema falló:', err.message);
  });
}

module.exports = { buildNotificationScript, notifySystem };
