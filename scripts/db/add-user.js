#!/usr/bin/env node
// Create a user in PostgreSQL. Usage: npm run add-user -- <username>
// The password is read from a hidden prompt (or NEW_PASSWORD env for automation).
const path = require('node:path');
const readline = require('node:readline');
require('dotenv').config({ quiet: true, path: path.join(__dirname, '..', '..', '.env') });

function ask(question) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = text => { if (text.includes(question)) process.stdout.write(text); };
    rl.question(question, answer => { rl.close(); process.stdout.write('\n'); resolve(answer); });
  });
}

(async () => {
  const username = String(process.argv[2] || '').trim().toLowerCase();
  if (!/^[a-z0-9_.-]{3,30}$/.test(username)) {
    console.error('Uso: npm run add-user -- <usuario>  (3 a 30 caracteres: letras, números, _ . -)');
    process.exit(1);
  }
  const password = process.env.NEW_PASSWORD || await ask(`Contraseña para ${username} (mínimo 10 caracteres): `);
  if (password.length < 10) { console.error('La contraseña debe tener al menos 10 caracteres.'); process.exit(1); }
  const db = require('../../src/backend/db');
  const { createUser } = require('../../src/backend/auth');
  const result = await createUser(username, password);
  console.log(result.ok ? `Usuario "${username}" creado (id ${result.userId}).` : `No se creó: ${result.error}`);
  await db.end();
  process.exit(result.ok ? 0 : 1);
})().catch(err => { console.error('ERROR:', err.message); process.exit(1); });
