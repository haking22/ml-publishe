// Tells the owner when something stops and needs a person: by email (SMTP) and by WhatsApp (Cloud API).
// Each channel is on only when all its settings are in .env; with none, nothing is sent.
// A notice that cannot be delivered is logged and never stops the work that raised it.

const clean = value => String(value || '').trim();

function emailConfig(env) {
  const user = clean(env.SMTP_USER), pass = clean(env.SMTP_PASS), to = clean(env.NOTIFY_EMAIL_TO);
  if (!user || !pass || !to) return null;
  return { host: clean(env.SMTP_HOST) || 'smtp.gmail.com', port: Number(env.SMTP_PORT) || 465, user, pass, to };
}

function whatsappConfig(env) {
  const token = clean(env.WHATSAPP_TOKEN), phoneId = clean(env.WHATSAPP_PHONE_ID);
  const to = clean(env.NOTIFY_WHATSAPP_TO).replace(/\D/g, '');
  if (!token || !phoneId || !to) return null;
  return { token, phoneId, to, template: clean(env.NOTIFY_WHATSAPP_TEMPLATE), lang: clean(env.NOTIFY_WHATSAPP_LANG) || 'es' };
}

async function sendEmail(config, subject, text) {
  const nodemailer = require('nodemailer');
  const transport = nodemailer.createTransport({
    host: config.host, port: config.port, secure: config.port === 465,
    auth: { user: config.user, pass: config.pass },
    connectionTimeout: 15000, socketTimeout: 15000
  });
  return transport.sendMail({ from: config.user, to: config.to, subject, text });
}

// WhatsApp only lets a business start a conversation with an approved template; free text arrives only within
// 24 h of the recipient's last message. The template has one body variable, which cannot hold line breaks.
function whatsappBody(config, text) {
  const base = { messaging_product: 'whatsapp', to: config.to };
  if (!config.template) return { ...base, type: 'text', text: { body: text.slice(0, 4000) } };
  const line = text.replace(/\s+/g, ' ').trim().slice(0, 900);
  return {
    ...base, type: 'template',
    template: { name: config.template, language: { code: config.lang }, components: [{ type: 'body', parameters: [{ type: 'text', text: line }] }] }
  };
}

async function sendWhatsApp(config, text, fetchFn = fetch) {
  const res = await fetchFn(`https://graph.facebook.com/v21.0/${config.phoneId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(whatsappBody(config, text)),
    signal: AbortSignal.timeout(15000)
  });
  if (!res.ok) throw new Error(`WhatsApp respondió ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

// Returns which channels delivered. Under the test runner nothing real is sent unless senders are injected.
async function notify(subject, message, { env = process.env, email = null, whatsapp = null } = {}) {
  const underTest = Boolean(env.NODE_TEST_CONTEXT);
  const channels = [
    ['correo', emailConfig(env), email || (underTest ? null : c => sendEmail(c, `ML Publisher: ${subject}`, message))],
    ['WhatsApp', whatsappConfig(env), whatsapp || (underTest ? null : c => sendWhatsApp(c, `ML Publisher: ${subject}. ${message}`))]
  ];
  const sent = [];
  await Promise.all(channels.map(async ([name, config, send]) => {
    if (!config || !send) return;
    try {
      await send(config);
      sent.push(name);
    } catch (err) {
      console.error(`No se pudo avisar por ${name}: ${err.message.split('\n')[0]}`);
    }
  }));
  return sent;
}

module.exports = { notify, sendEmail, emailConfig, whatsappConfig, whatsappBody, sendWhatsApp };
