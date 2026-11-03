-- Correcciones que el usuario hizo a mano en Chrome fuera de Ubicación: qué campo de qué sección cambió y a qué valor.
-- La próxima propiedad del mismo tipo las aplica sola cuando Mercado Libre no deja confirmar esa sección.
CREATE TABLE IF NOT EXISTS learned_fixes (
  fix_key VARCHAR(500) PRIMARY KEY, -- tipo|sección|clase|campo, normalizado
  property_type TEXT,               -- tipo de Plusval (Apartamento, Casa, …); vacío = cualquiera
  task VARCHAR(100) NOT NULL,       -- sección del formulario de Mercado Libre (title_task, …)
  field_kind VARCHAR(20) NOT NULL,  -- choice (lista), radio o check
  field_label TEXT NOT NULL,        -- etiqueta visible del campo
  value TEXT NOT NULL,              -- lo que el usuario eligió
  learned_from_user INTEGER REFERENCES users(id) ON DELETE SET NULL,
  learned_from_property VARCHAR(255),
  uses INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Los campos de la sección tal como quedaron cuando falló, para comparar con lo que el usuario dejó al continuar.
ALTER TABLE publish_errors ADD COLUMN IF NOT EXISTS resume_fields JSONB;
