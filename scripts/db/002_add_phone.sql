-- Phase 6: legacy users.json stores a phone number besides whatsapp
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone VARCHAR(20);
