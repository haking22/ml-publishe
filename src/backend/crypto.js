/**
 * Encryption utilities for ML tokens
 * Uses AES-256-GCM for authenticated encryption
 */

const crypto = require('crypto');

const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY;
const ALGORITHM = 'aes-256-gcm';

if (!ENCRYPTION_KEY) {
  throw new Error('ENCRYPTION_KEY environment variable is required');
}

// Decode the base64 key
const keyBuffer = Buffer.from(ENCRYPTION_KEY, 'base64');

if (keyBuffer.length !== 32) {
  throw new Error('ENCRYPTION_KEY must be 32 bytes (base64 encoded)');
}

/**
 * Encrypt sensitive data (ML tokens, credentials)
 * @param {string} plaintext - Data to encrypt
 * @returns {string} iv:ciphertext:authTag (base64 encoded)
 */
function encrypt(plaintext) {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv(ALGORITHM, keyBuffer, iv);

  let encrypted = cipher.update(plaintext, 'utf8', 'hex');
  encrypted += cipher.final('hex');

  const authTag = cipher.getAuthTag();

  // Return iv:ciphertext:authTag all base64
  return `${iv.toString('base64')}:${encrypted}:${authTag.toString('base64')}`;
}

/**
 * Decrypt sensitive data
 * @param {string} encrypted - Encrypted string from encrypt()
 * @returns {string} Original plaintext
 */
function decrypt(encrypted) {
  try {
    const [ivB64, ciphertextHex, authTagB64] = encrypted.split(':');

    // ciphertext may legitimately be empty (encrypting ''), but iv and tag must exist
    if (!ivB64 || ciphertextHex === undefined || !authTagB64) {
      throw new Error('Invalid encrypted format');
    }

    const iv = Buffer.from(ivB64, 'base64');
    const authTag = Buffer.from(authTagB64, 'base64');

    const decipher = crypto.createDecipheriv(ALGORITHM, keyBuffer, iv);
    decipher.setAuthTag(authTag);

    let decrypted = decipher.update(ciphertextHex, 'hex', 'utf8');
    decrypted += decipher.final('utf8');

    return decrypted;
  } catch (err) {
    throw new Error(`Decryption failed: ${err.message}`);
  }
}

module.exports = {
  encrypt,
  decrypt,
};
