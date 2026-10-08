-- ML Publisher Database Schema
-- Phase 1 initialization

-- Users table
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username VARCHAR(255) UNIQUE NOT NULL,
  email VARCHAR(255),
  password_hash VARCHAR(255) NOT NULL,
  whatsapp VARCHAR(20),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ML Accounts (OAuth tokens)
CREATE TABLE IF NOT EXISTS ml_accounts (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  ml_user_id VARCHAR(255) NOT NULL,
  access_token_encrypted TEXT NOT NULL,
  refresh_token_encrypted TEXT NOT NULL,
  expires_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Inventory (properties to publish)
CREATE TABLE IF NOT EXISTS inventory (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  property_id VARCHAR(255) NOT NULL,
  title VARCHAR(500),
  source_url TEXT,
  ml_url TEXT,
  ml_item_id VARCHAR(255),
  published_at TIMESTAMP,
  synced_at TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  deleted_at TIMESTAMP,
  UNIQUE(user_id, property_id)
);

-- Publishing jobs (async job queue)
CREATE TABLE IF NOT EXISTS publishing_jobs (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  property_url TEXT NOT NULL,
  status VARCHAR(50) DEFAULT 'pending', -- pending, processing, completed, failed
  error_message TEXT,
  result JSONB,
  attempts INTEGER DEFAULT 0,
  locked_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  started_at TIMESTAMP,
  completed_at TIMESTAMP
);

-- Legal acceptance
CREATE TABLE IF NOT EXISTS legal_acceptance (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  accepted_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Indexes for performance
CREATE INDEX idx_inventory_user_id ON inventory(user_id);
CREATE INDEX idx_inventory_user_property ON inventory(user_id, property_id);
CREATE INDEX idx_publishing_jobs_status_created ON publishing_jobs(status, created_at);
CREATE INDEX idx_publishing_jobs_user_id ON publishing_jobs(user_id);
CREATE INDEX idx_publishing_jobs_locked ON publishing_jobs(locked_at) WHERE locked_at IS NOT NULL;
CREATE INDEX idx_ml_accounts_user_id ON ml_accounts(user_id);
CREATE INDEX idx_users_username ON users(username);
CREATE INDEX idx_users_email ON users(email);

-- Enable UUID extension for future use (optional)
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
