// Real PostgreSQL for tests via embedded-postgres (downloaded as an npm dev dependency).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Pool } = require('pg');

async function startTestPg({ port = 54329 } = {}) {
  const EmbeddedPostgres = require('embedded-postgres').default;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mlpub-pg-'));
  const server = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'test', port, persistent: false, onLog: () => {}, onError: () => {} });
  await server.initialise();
  await server.start();
  await server.createDatabase('mlpub_test');
  const url = `postgresql://postgres:test@localhost:${port}/mlpub_test`;
  const pool = new Pool({ connectionString: url });

  const sqlDir = path.join(__dirname, '..', '..', 'scripts', 'db');
  for (const file of fs.readdirSync(sqlDir).filter(f => /^\d+_.+\.sql$/.test(f)).sort()) {
    await pool.query(fs.readFileSync(path.join(sqlDir, file), 'utf8'));
  }

  return {
    url,
    pool,
    async reset() {
      await pool.query('TRUNCATE users, ml_accounts, inventory, publishing_jobs, legal_acceptance RESTART IDENTITY CASCADE');
    },
    async stop() {
      await pool.end().catch(() => {});
      await server.stop();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

module.exports = { startTestPg };
