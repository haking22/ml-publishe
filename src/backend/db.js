/**
 * Database connection pool
 *
 * Usage:
 *   const db = require('./db');
 *   const result = await db.query('SELECT * FROM users WHERE id = $1', [userId]);
 *   const client = await db.connect(); // for transactions
 *   await client.release();
 */

const { Pool } = require('pg');

const DATABASE_URL = process.env.DATABASE_URL;

if (!DATABASE_URL) {
  throw new Error('DATABASE_URL environment variable is required');
}

// Create pool with SSL for production
const pool = new Pool({
  connectionString: DATABASE_URL,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 2000,
  // SSL configuration for production (Railway uses SSL)
  ssl: process.env.NODE_ENV === 'production'
    ? { rejectUnauthorized: false }
    : false,
});

// Log pool events in development
if (process.env.NODE_ENV !== 'production') {
  pool.on('error', (err) => {
    console.error('Unexpected error on idle client', err);
  });
}

module.exports = {
  pool,
  // Query wrapper
  query: (text, params) => pool.query(text, params),
  // Get client for transactions
  connect: () => pool.connect(),
  // End pool (on shutdown)
  end: () => pool.end(),
};
