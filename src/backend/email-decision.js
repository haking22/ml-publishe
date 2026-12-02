// Sends the error of a publication by email with numbered options, waits for the reply and returns the choice,
// so a batch can go on without anyone at the screen. Off unless NOTIFY_REPLIES=true and email is configured.
// A reply counts only if it answers that exact message (In-Reply-To) and comes from NOTIFY_EMAIL_TO.
const crypto = require('node:crypto');
const { emailConfig, sendEmail } = require('./notify');

const POLL_MS = 20 * 1000;

const repliesEnabled = (env = process.env) => String(env.NOTIFY_REPLIES).trim() === 'true' && Boolean(emailConfig(env)) && !env.NODE_TEST_CONTEXT;

// Mercado Libre's own suggestions first (retry with that one), then retry, skip and stop.
function buildOptions(choice) {
  const picks = (choice?.options || []).map(o => ({ label: `Usar "${o}" y reintentar`, action: 'retry', answer: o }));
  return [
    ...picks,
    { label: 'Reintentar (si ya lo corregiste en Chrome)', action: 'retry' },
    { label: 'Saltar este anuncio y continuar', action: 'continue' },
    { label: 'Detener el lote', action: 'stop' }
  ];
}

// The choice is the number (or word) on the first line the person wrote; quoted lines of our message are ignored.
function parseReply(text, options) {
  const line = String(text || '').split(/\r?\n/).map(l => l.trim()).find(l => l && !l.startsWith('>'));
  if (!line) return null;
  const number = line.match(/^(\d{1,2})(?![\d])/);
  if (number) return options[Number(number[1]) - 1] || null;
  const word = line.toLowerCase();
  const action = /^reintentar/.test(word) ? 'retry' : /^saltar/.test(word) ? 'continue' : /^detener/.test(word) ? 'stop' : null;
  return action ? options.find(o => o.action === action && !o.answer) : null;
}

function buildMessage({ propertyId, userId, stage, message, options, minutes }) {
  return [
    `Falló la publicación de la propiedad ${propertyId} (usuario ${userId}).`,
    `https://plusval.com.do/propiedad/${propertyId}`,
    stage ? `Etapa: ${stage}` : null,
    `Error: ${message}`,
    '',
    'Responde este correo escribiendo solo el número:',
    ...options.map((o, i) => `  ${i + 1}. ${o.label}`),
    '',
    `Espero tu respuesta ${minutes} minutos.`
  ].filter(line => line !== null).join('\n');
}

async function findReply(config, messageId) {
  const { ImapFlow } = require('imapflow');
  const { simpleParser } = require('mailparser');
  const client = new ImapFlow({ host: config.imapHost, port: 993, secure: true, auth: { user: config.user, pass: config.pass }, logger: false });
  client.on('error', () => {});
  await client.connect();
  try {
    const lock = await client.getMailboxLock('INBOX');
    try {
      const uids = await client.search({ header: { 'in-reply-to': messageId } }, { uid: true });
      for (const uid of uids || []) {
        const raw = await client.fetchOne(uid, { source: true }, { uid: true });
        const mail = await simpleParser(raw.source);
        const from = mail.from?.value?.[0]?.address?.toLowerCase();
        if (from === config.to.toLowerCase() && mail.inReplyTo === messageId) return mail.text || '';
      }
      return null;
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => {});
  }
}

const sleep = (ms, signal) => new Promise(resolve => {
  const done = () => { clearTimeout(timer); signal?.removeEventListener('abort', done); resolve(); };
  const timer = setTimeout(done, ms);
  signal?.addEventListener('abort', done);
});

// Resolves to { action, answer } or null (no usable reply in time, aborted, or the mail could not be sent).
async function askByEmail(info, { env = process.env, signal, timeoutMs = 30 * 60 * 1000, send = sendEmail, find = findReply, pollMs = POLL_MS } = {}) {
  const email = emailConfig(env);
  if (!email) return null;
  const config = { ...email, imapHost: String(env.IMAP_HOST || '').trim() || 'imap.gmail.com' };
  const options = buildOptions(info.choice);
  const subject = `ML Publisher: error en ${info.propertyId} [${crypto.randomBytes(4).toString('hex')}]`;
  let messageId;
  try {
    messageId = (await send(config, subject, buildMessage({ ...info, options, minutes: Math.round(timeoutMs / 60000) })))?.messageId;
  } catch (err) {
    console.error(`No se pudo enviar el correo del error: ${err.message.split('\n')[0]}`);
    return null;
  }
  if (!messageId) return null;
  const started = Date.now();
  while (!signal?.aborted && Date.now() - started < timeoutMs) {
    await sleep(pollMs, signal);
    if (signal?.aborted) break;
    try {
      const text = await find(config, messageId);
      const picked = text === null ? null : parseReply(text, options);
      if (picked) {
        await send(config, `Re: ${subject}`, `Recibido: ${picked.label}. Continúo.`).catch(() => {});
        return { action: picked.action, answer: picked.answer || null };
      }
    } catch (err) {
      console.error(`No se pudo leer la respuesta por correo: ${err.message.split('\n')[0]}`);
    }
  }
  return null;
}

module.exports = { askByEmail, repliesEnabled, buildOptions, parseReply, buildMessage };
