#!/usr/bin/env node
// Set a user's password in PostgreSQL. Usage: npm run set-user-password -- <username>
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
  if (!username) { console.error('Uso: npm run set-user-password -- <usuario>'); process.exit(1); }
  const password = process.env.NEW_PASSWORD || await ask(`Nueva contraseña para ${username} (mínimo 10 caracteres): `);
  if (password.length < 10) { console.error('La contraseña debe tener al menos 10 caracteres.'); process.exit(1); }
  const db = require('../../src/backend/db');
  const { hashPassword } = require('../../src/backend/auth');
  const r = await db.query('UPDATE users SET password_hash = $1, updated_at = CURRENT_TIMESTAMP WHERE username = $2', [hashPassword(password), username]);
  console.log(r.rowCount ? `Contraseña actualizada para ${username}.` : `Usuario "${username}" no existe.`);
  await db.end();
  process.exit(r.rowCount ? 0 : 1);
})().catch(err => { console.error('ERROR:', err.message); process.exit(1); });
