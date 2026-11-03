-- Dónde quedó cada fallo (para continuar su formulario después del lote) y cómo se resolvió.
ALTER TABLE publish_errors ADD COLUMN IF NOT EXISTS title TEXT;
ALTER TABLE publish_errors ADD COLUMN IF NOT EXISTS resume_task VARCHAR(100);
ALTER TABLE publish_errors ADD COLUMN IF NOT EXISTS resume_form VARCHAR(300);
ALTER TABLE publish_errors ADD COLUMN IF NOT EXISTS choice JSONB;
-- continuada (desde la etapa que falló), nuevo intento, publicada en lote, publicada a mano, descartada
ALTER TABLE publish_errors ADD COLUMN IF NOT EXISTS resolution VARCHAR(30);
ALTER TABLE publish_errors ADD COLUMN IF NOT EXISTS resolved_from_stage VARCHAR(100);
ALTER TABLE publish_errors ADD COLUMN IF NOT EXISTS chosen_address TEXT;
ALTER TABLE publish_errors ADD COLUMN IF NOT EXISTS resolution_note TEXT;
ALTER TABLE publish_errors ADD COLUMN IF NOT EXISTS ml_url TEXT;
