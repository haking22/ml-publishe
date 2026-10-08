-- Phase 7: synced_at is the server-clock pull cursor for inventory sync.
UPDATE inventory SET synced_at = COALESCE(updated_at, CURRENT_TIMESTAMP) WHERE synced_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_inventory_user_synced ON inventory(user_id, synced_at);
