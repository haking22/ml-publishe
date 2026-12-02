-- Plusval id of each Mercado Libre listing, read once from its description ("ID: <id>").
-- The sync reads it from here instead of opening the same listings on every run.
CREATE TABLE IF NOT EXISTS ml_listing_ids (
  user_id INTEGER NOT NULL,
  ml_code VARCHAR(20) NOT NULL,
  plusval_id VARCHAR(20) NOT NULL,
  read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, ml_code)
);
