const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const readline = require('node:readline');
const { hashPassword } = require('../src/backend/auth');

const ENV = path.join(__dirname, '..', '.env');
const USER = 'luis22';

function ask(question) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    // Hide typed characters.
    rl._writeToOutput = text => { if (text.includes(question)) process.stdout.write(text); };
    rl.question(question, answer => { rl.close(); process.stdout.write('\n'); resolve(answer); });
  });
}

function setVar(content, key, value) {
  const line = `${key}=${value}`;
  return new RegExp(`^${key}=.*$`, 'm').test(content)
    ? content.replace(new RegExp(`^${key}=.*$`, 'm'), line)
    : `${content.replace(/\n?$/, '\n')}${line}\n`;
}

(async () => {
  const password = await ask(`Nueva contraseña para ${USER} (mínimo 10 caracteres): `);
  if (password.length < 10) {
    console.error('La contraseña debe tener al menos 10 caracteres.');
    process.exit(1);
  }
  if ((await ask('Repite la contraseña: ')) !== password) {
    console.error('Las contraseñas no coinciden.');
    process.exit(1);
  }
  let env = fs.existsSync(ENV) ? fs.readFileSync(ENV, 'utf8') : '';
  env = setVar(env, 'APP_USER', USER);
  env = setVar(env, 'APP_PASSWORD_HASH', hashPassword(password));
  if (!/^SESSION_SECRET=.{32,}$/m.test(env)) env = setVar(env, 'SESSION_SECRET', crypto.randomBytes(32).toString('hex'));
  fs.writeFileSync(ENV, env, { mode: 0o600 });
  console.log(`Listo. Usuario ${USER} configurado. Reinicia el servidor para aplicarlo.`);
})();
