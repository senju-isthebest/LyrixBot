'use strict';
const crypto = require('crypto');

const PREFIX = 'enc:v1:';

function deriveKey(secret) {
  return crypto.hkdfSync('sha256', Buffer.from(String(secret)), Buffer.from('lyrix-session-token-v1'), Buffer.from('aes-256-gcm'), 32);
}

function encryptToken(plain, secret) {
  const key = Buffer.from(deriveKey(secret));
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), ct]).toString('base64url');
}

function decryptToken(value, secret) {
  if (typeof value !== 'string' || !value.startsWith(PREFIX)) return value;
  try {
    const raw = Buffer.from(value.slice(PREFIX.length), 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(deriveKey(secret)), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

const isEncrypted = (v) => typeof v === 'string' && v.startsWith(PREFIX);

module.exports = { encryptToken, decryptToken, isEncrypted, PREFIX };
