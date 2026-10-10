-- Seguimiento del ciclo de vida de cada anuncio: revisión en Plusval, pausa y cierre en Mercado Libre.
ALTER TABLE inventory ADD COLUMN IF NOT EXISTS plusval_status VARCHAR(20);
ALTER TABLE inventory ADD COLUMN IF NOT EXISTS last_validated_at TIMESTAMP;
ALTER TABLE inventory ADD COLUMN IF NOT EXISTS paused_at TIMESTAMP;
ALTER TABLE inventory ADD COLUMN IF NOT EXISTS ml_closed_at TIMESTAMP;
CREATE INDEX IF NOT EXISTS idx_inventory_validation ON inventory(user_id, last_validated_at);
