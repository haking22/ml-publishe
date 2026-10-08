#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../../.env') });
const { Pool } = require('pg');

// Database configuration from environment
const DATABASE_URL = process.env.DATABASE_URL;

if (!DATABASE_URL) {
  console.error('ERROR: DATABASE_URL environment variable not set');
  console.error('Set it in .env file or export it:');
  console.error('  export DATABASE_URL="postgresql://user:password@host:5432/db"');
  process.exit(1);
}

// Parse DATABASE_URL to handle SSL in production
const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
});

/**
 * Run all SQL migration files in sequence
 */
async function migrate() {
  const client = await pool.connect();

  try {
    console.log('Starting database migration...');

    // Create migrations table if it doesn't exist
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        executed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    console.log('✓ Migrations table ready');

    // Get all SQL files in scripts/db directory
    const dbDir = __dirname;
    const files = fs.readdirSync(dbDir)
      .filter(f => f.match(/^\d+_.+\.sql$/))
      .sort();

    if (files.length === 0) {
      console.log('ℹ No migration files found');
      return;
    }

    // Run each migration
    for (const file of files) {
      const version = parseInt(file.split('_')[0], 10);
      const filePath = path.join(dbDir, file);

      // Check if already executed
      const result = await client.query(
        'SELECT 1 FROM schema_migrations WHERE version = $1',
        [version]
      );

      if (result.rows.length > 0) {
        console.log(`⊘ Skipped: ${file} (already executed)`);
        continue;
      }

      // Read and execute migration
      const sql = fs.readFileSync(filePath, 'utf8');

      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query(
          'INSERT INTO schema_migrations (version, name) VALUES ($1, $2)',
          [version, file]
        );
        await client.query('COMMIT');
        console.log(`✓ Executed: ${file}`);
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Failed to execute ${file}: ${err.message}`);
      }
    }

    console.log('\n✓ Migration complete');

    // Display current state
    const tables = await client.query(`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public'
      ORDER BY table_name
    `);

    console.log('\nTables created:');
    tables.rows.forEach(row => {
      console.log(`  - ${row.table_name}`);
    });

  } catch (err) {
    console.error('ERROR:', err.message);
    process.exit(1);
  } finally {
    await client.end();
    await pool.end();
  }
}

// Run migration
migrate().catch(err => {
  console.error('FATAL:', err);
  process.exit(1);
});
