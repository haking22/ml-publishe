-- Cada fallo al publicar queda registrado para revisarlo después (informe nocturno y agente de corrección).
CREATE TABLE IF NOT EXISTS publish_errors (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  batch_id VARCHAR(64),
  property_id VARCHAR(255) NOT NULL,
  stage VARCHAR(100),
  message TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'abierto', -- abierto, resuelto
  occurred_at TIMESTAMP NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_publish_errors_open ON publish_errors(user_id, status);
