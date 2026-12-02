#!/usr/bin/env node
// Envía un aviso de prueba por los canales configurados en .env: npm run probar-avisos
const path = require('node:path');
require('dotenv').config({ quiet: true, path: path.join(__dirname, '..', '.env') });
const { notify, emailConfig, whatsappConfig } = require('../src/backend/notify');

(async () => {
  console.log('Correo configurado:', Boolean(emailConfig(process.env)), '· WhatsApp configurado:', Boolean(whatsappConfig(process.env)));
  const sent = await notify('prueba de avisos', 'Si lees esto, los avisos funcionan.');
  console.log(sent.length ? `Enviado por: ${sent.join(', ')}` : 'No se envió nada.');
})();
