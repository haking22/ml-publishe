// Lanzador de la app de Mac. Se ejecuta con el Node que viene dentro del .app.
// Arranca PostgreSQL embebido, aplica migraciones, crea el primer usuario,
// levanta el servidor y muestra un diálogo para detenerlo.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { spawn, spawnSync } = require('node:child_process');

const RES = __dirname; // Contents/Resources
const APP = path.join(RES, 'app');
const NODE = path.join(RES, 'node', 'bin', 'node');
const SUPPORT = path.join(os.homedir(), 'Library', 'Application Support', 'ML Publisher');
const CONFIG_FILE = path.join(SUPPORT, 'config.json');
const LOG_FILE = path.join(SUPPORT, 'app.log');
const PG_PORT = Number(process.env.ML_PG_PORT) || 5433;
const APP_PORT = Number(process.env.ML_APP_PORT) || 3000;
const DB_NAME = 'mlpublisher';

fs.mkdirSync(SUPPORT, { recursive: true });
const log = (msg) => fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${msg}\n`);

function alert(text) {
  const safe = text.replace(/["\\]/g, ' ');
  spawnSync('osascript', ['-e', `display dialog "${safe}" buttons {"OK"} default button 1 with icon stop`]);
}

function askUser() {
  const script = `
    set u to text returned of (display dialog "Crea tu usuario para entrar a ML Publisher (3 a 30 caracteres: letras, números, _ . -):" default answer "" buttons {"Cancelar", "Crear"} default button "Crear")
    set p to text returned of (display dialog "Contraseña para " & u & " (mínimo 10 caracteres):" default answer "" with hidden answer buttons {"Cancelar", "Crear"} default button "Crear")
    return u & linefeed & p`;
  const r = spawnSync('osascript', ['-e', script], { encoding: 'utf8' });
  if (r.status !== 0) return null;
  const [username, password] = r.stdout.trim().split('\n');
  return { username, password };
}

function loadConfig() {
  if (fs.existsSync(CONFIG_FILE)) return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  const config = {
    sessionSecret: crypto.randomBytes(32).toString('hex'),
    pgPassword: crypto.randomBytes(24).toString('hex'),
    userCreated: false,
  };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2), { mode: 0o600 });
  return config;
}

function linkIfMissing(target, link) {
  if (!fs.existsSync(link) && !fs.lstatSync(link, { throwIfNoEntry: false })) fs.symlinkSync(target, link);
}

function runNode(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(NODE, args, { cwd: APP, env, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (d) => log(String(d).trimEnd()));
    child.stderr.on('data', (d) => log(String(d).trimEnd()));
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${args[0]} terminó con código ${code}`))));
  });
}

async function main() {
  const config = loadConfig();

  // Datos que la app espera en la carpeta del código: se redirigen a Application Support.
  const dataDir = path.join(SUPPORT, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  linkIfMissing(dataDir, path.join(APP, 'data'));
  fs.mkdirSync(path.join(SUPPORT, 'ml-chrome-profile'), { recursive: true });

  // 1) PostgreSQL embebido.
  const { default: EmbeddedPostgres } = await import(
    pathToFileURL(path.join(APP, 'node_modules', 'embedded-postgres', 'dist', 'index.js')).href);
  const pgDir = path.join(SUPPORT, 'pgdata');
  const pg = new EmbeddedPostgres({
    databaseDir: pgDir,
    port: PG_PORT,
    user: 'postgres',
    password: config.pgPassword,
    authMethod: 'scram-sha-256',
    persistent: true,
    onLog: (m) => log(`[pg] ${m}`),
    onError: (m) => log(`[pg:error] ${m}`),
  });
  if (!fs.existsSync(path.join(pgDir, 'PG_VERSION'))) await pg.initialise();
  await pg.start();

  const { Client } = require(path.join(APP, 'node_modules', 'pg'));
  const dbUrl = `postgresql://postgres:${encodeURIComponent(config.pgPassword)}@127.0.0.1:${PG_PORT}/postgres`;
  const admin = new Client({ connectionString: dbUrl });
  await admin.connect();
  const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [DB_NAME]);
  if (exists.rowCount === 0) await admin.query(`CREATE DATABASE ${DB_NAME}`);
  await admin.end();

  const env = {
    ...process.env,
    NODE_ENV: 'development',
    HOST: '127.0.0.1',
    PORT: String(APP_PORT),
    SESSION_SECRET: config.sessionSecret,
    DATABASE_URL: `postgresql://postgres:${encodeURIComponent(config.pgPassword)}@127.0.0.1:${PG_PORT}/${DB_NAME}`,
    CHROME_PROFILE_DIR: path.join(SUPPORT, 'ml-chrome-profile'),
    LEGAL_ACCEPTANCE_FILE: path.join(dataDir, 'legal-acceptance.json'),
  };

  // 2) Migraciones.
  await runNode(['scripts/db/migrate.js'], env);

  // 3) Primer usuario, con diálogo gráfico.
  if (!config.userCreated) {
    const creds = askUser();
    if (!creds) {
      await pg.stop();
      return;
    }
    await runNode(['scripts/db/add-user.js', creds.username], { ...env, NEW_PASSWORD: creds.password });
    config.userCreated = true;
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2), { mode: 0o600 });
  }

  // 4) Servidor.
  const server = spawn(NODE, ['src/backend/server.js'], { cwd: APP, env, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stdout.on('data', (d) => log(String(d).trimEnd()));
  server.stderr.on('data', (d) => log(String(d).trimEnd()));
  server.on('exit', (code) => log(`servidor terminó (código ${code})`));

  spawnSync('open', [`http://127.0.0.1:${APP_PORT}`]);

  // 5) Diálogo para detener. Al cerrarlo se apaga todo.
  const panel = spawn('osascript', ['-e',
    'display dialog "ML Publisher está en ejecución en http://127.0.0.1:" & "'+APP_PORT+'" buttons {"Detener"} default button 1']);
  await new Promise((resolve) => panel.on('exit', resolve));

  log('Deteniendo');
  server.kill('SIGTERM');
  await pg.stop();
}

main().catch((err) => {
  log(`ERROR: ${err.stack || err}`);
  alert(`ML Publisher no pudo arrancar.\n\n${err.message}\n\nRevisa el registro en ~/Library/Application Support/ML Publisher/app.log`);
  process.exit(1);
});
