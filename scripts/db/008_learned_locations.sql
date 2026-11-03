-- Ubicaciones que el usuario corrigió a mano: para el sector y ciudad de Plusval, lo que Mercado Libre aceptó.
-- La próxima propiedad del mismo sector usa esto antes de buscar por su cuenta.
CREATE TABLE IF NOT EXISTS learned_locations (
  location_key VARCHAR(300) PRIMARY KEY, -- sector|ciudad de Plusval, normalizado
  plusval_sector TEXT,
  plusval_city TEXT,
  address TEXT,       -- la sugerencia de dirección de Mercado Libre
  state TEXT,         -- Estado de Mercado Libre
  city TEXT,          -- Ciudad de Mercado Libre
  neighborhood TEXT,  -- Barrio de Mercado Libre
  learned_from_user INTEGER REFERENCES users(id) ON DELETE SET NULL,
  learned_from_property VARCHAR(255),
  uses INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
