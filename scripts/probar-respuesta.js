#!/usr/bin/env node
// Envía un error DE PRUEBA con opciones y espera tu respuesta por correo. No publica ni cambia nada.
const path = require('node:path');
require('dotenv').config({ quiet: true, path: path.join(__dirname, '..', '.env') });
const { askByEmail, repliesEnabled } = require('../src/backend/email-decision');

(async () => {
  if (!repliesEnabled()) return console.log('Falta NOTIFY_REPLIES=true o los datos del correo en .env');
  console.log('Enviando el error de prueba; espero la respuesta hasta 15 minutos…');
  const reply = await askByEmail({
    propertyId: 'PRUEBA', userId: 0, stage: 'Ubicación', message: 'ESTO ES UNA PRUEBA. Mercado Libre no encontró la dirección.',
    choice: { options: ['Naco, Distrito Nacional'] }
  }, { timeoutMs: 15 * 60 * 1000 });
  console.log(reply ? `RESPUESTA RECIBIDA: ${reply.action}${reply.answer ? ` · ${reply.answer}` : ''}` : 'No llegó una respuesta válida.');
})();
