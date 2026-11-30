import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';

export const GENESIS_HASH = '0'.repeat(64);
const AES_ALGORITHM = 'aes-256-gcm';
const SCRYPT_KEY_LEN = 32;
const IV_LEN = 12;
const SALT_LEN = 16;

/**
 * Deterministically serialize a JS value with sorted object keys.
 * Ensures identical hashes/HMACs across platforms and key insertion orders.
 */
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  const entries = keys
    .filter((k) => value[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`);
  return `{${entries.join(',')}}`;
}

/**
 * Compute hex-encoded SHA-256 digest of a string, Buffer, or Uint8Array.
 */
export function sha256(data) {
  const hash = crypto.createHash('sha256');
  if (typeof data === 'string') {
    hash.update(data, 'utf8');
  } else if (Buffer.isBuffer(data) || data instanceof Uint8Array) {
    hash.update(data);
  } else {
    hash.update(canonicalJson(data), 'utf8');
  }
  return hash.digest('hex');
}

/**
 * Synchronously compute hex-encoded SHA-256 digest of a file on disk.
 */
export function sha256FileSync(filePath) {
  const buf = fs.readFileSync(filePath);
  return sha256(buf);
}

/**
 * Asynchronously compute hex-encoded SHA-256 digest of a file on disk.
 */
export async function sha256File(filePath) {
  const buf = await fsp.readFile(filePath);
  return sha256(buf);
}

/**
 * Constant-time equality comparison for strings or Buffers.
 */
export function constantTimeEqual(a, b) {
  const bufA = Buffer.isBuffer(a) ? a : Buffer.from(String(a), 'utf8');
  const bufB = Buffer.isBuffer(b) ? b : Buffer.from(String(b), 'utf8');
  if (bufA.length !== bufB.length) {
    // Compare against dummy buffer of same length to avoid timing leak on short-circuit,
    // then return false.
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Compute hex-encoded HMAC-SHA256 signature.
 */
export function hmacSha256(secret, data) {
  const key = Buffer.isBuffer(secret) ? secret : Buffer.from(String(secret), 'utf8');
  const payload =
    typeof data === 'string'
      ? Buffer.from(data, 'utf8')
      : Buffer.isBuffer(data) || data instanceof Uint8Array
        ? data
        : Buffer.from(canonicalJson(data), 'utf8');
  return crypto.createHmac('sha256', key).update(payload).digest('hex');
}

/**
 * Verify a hex-encoded HMAC-SHA256 signature in constant time.
 */
export function verifyHmacSha256(secret, data, signatureHex) {
  if (typeof signatureHex !== 'string' || !/^[0-9a-fA-F]{64}$/.test(signatureHex)) {
    return false;
  }
  const expected = hmacSha256(secret, data);
  const expectedBuf = Buffer.from(expected, 'hex');
  const actualBuf = Buffer.from(signatureHex, 'hex');
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

/**
 * Derive a 32-byte encryption key from a passphrase and salt using scrypt.
 */
export function deriveKey(passphrase, salt, length = SCRYPT_KEY_LEN) {
  const saltBuf = Buffer.isBuffer(salt) ? salt : Buffer.from(String(salt), 'base64');
  return crypto.scryptSync(passphrase, saltBuf, length, { N: 16384, r: 8, p: 1 });
}

/**
 * Encrypt UTF-8 plaintext using AES-256-GCM.
 * Accepts either a raw 32-byte Buffer key or a passphrase string (derived via scrypt + random salt).
 */
export function encryptAesGcm(plaintext, keyOrPassphrase, aad = '') {
  const iv = crypto.randomBytes(IV_LEN);
  let key;
  let saltB64 = null;

  if (Buffer.isBuffer(keyOrPassphrase) && keyOrPassphrase.length === 32) {
    key = keyOrPassphrase;
  } else {
    const salt = crypto.randomBytes(SALT_LEN);
    saltB64 = salt.toString('base64');
    key = deriveKey(String(keyOrPassphrase), salt, SCRYPT_KEY_LEN);
  }

  const cipher = crypto.createCipheriv(AES_ALGORITHM, key, iv);
  if (aad) {
    cipher.setAAD(Buffer.from(String(aad), 'utf8'));
  }

  const input = typeof plaintext === 'string' ? Buffer.from(plaintext, 'utf8') : Buffer.from(plaintext);
  const encrypted = Buffer.concat([cipher.update(input), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    v: 1,
    alg: AES_ALGORITHM,
    salt: saltB64,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
  };
}

/**
 * Decrypt an AES-256-GCM envelope produced by encryptAesGcm.
 */
export function decryptAesGcm(envelope, keyOrPassphrase, aad = '') {
  if (!envelope || typeof envelope !== 'object' || envelope.alg !== AES_ALGORITHM) {
    throw new Error('Invalid AES-256-GCM envelope');
  }

  const iv = Buffer.from(envelope.iv, 'base64');
  const tag = Buffer.from(envelope.tag, 'base64');
  const ciphertext = Buffer.from(envelope.ciphertext, 'base64');

  let key;
  if (Buffer.isBuffer(keyOrPassphrase) && keyOrPassphrase.length === 32 && !envelope.salt) {
    key = keyOrPassphrase;
  } else {
    if (!envelope.salt) {
      throw new Error('Missing KDF salt in AES-256-GCM envelope');
    }
    key = deriveKey(String(keyOrPassphrase), Buffer.from(envelope.salt, 'base64'), SCRYPT_KEY_LEN);
  }

  const decipher = crypto.createDecipheriv(AES_ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  if (aad) {
    decipher.setAAD(Buffer.from(String(aad), 'utf8'));
  }

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

/**
 * Generate a cryptographically secure pairing token (URL-safe).
 */
export function generatePairingToken(bytes = 32, prefix = 'hrl_') {
  const token = crypto.randomBytes(bytes).toString('base64url');
  return `${prefix}${token}`;
}

/**
 * Generate a cryptographically secure numeric pairing code (default 6 digits).
 */
export function generatePairingCode(digits = 6) {
  const safeDigits = Math.max(4, Math.min(12, Math.floor(digits)));
  const max = 10 ** safeDigits;
  const num = crypto.randomInt(0, max);
  return String(num).padStart(safeDigits, '0');
}

/**
 * Generate a random UUID with an optional prefix.
 */
export function generateId(prefix = '') {
  const id = crypto.randomUUID();
  return prefix ? `${prefix}_${id}` : id;
}

/**
 * Compute the hash for a single node in a tamper-evident hash chain.
 */
export function computeChainHash(prevHash, index, timestamp, payload) {
  const material = `${prevHash}|${index}|${timestamp}|${canonicalJson(payload)}`;
  return sha256(material);
}

/**
 * Append/build a tamper-evident hash-chained audit entry.
 */
export function createHashChainEntry(prevEntryOrHash, payload, indexOverride) {
  let prevHash = GENESIS_HASH;
  let index = 0;

  if (prevEntryOrHash && typeof prevEntryOrHash === 'object' && typeof prevEntryOrHash.hash === 'string') {
    prevHash = prevEntryOrHash.hash;
    index = typeof prevEntryOrHash.index === 'number' ? prevEntryOrHash.index + 1 : 0;
  } else if (typeof prevEntryOrHash === 'string' && prevEntryOrHash.length > 0) {
    prevHash = prevEntryOrHash;
  }

  if (typeof indexOverride === 'number') {
    index = indexOverride;
  }

  const timestamp = new Date().toISOString();
  const hash = computeChainHash(prevHash, index, timestamp, payload);

  return {
    index,
    timestamp,
    prevHash,
    payload,
    hash,
  };
}

/**
 * Verify an entire tamper-evident hash chain from index 0 to N-1.
 */
export function verifyHashChain(entries) {
  if (!Array.isArray(entries)) {
    return { valid: false, length: 0, brokenIndex: 0, reason: 'Entries must be an array' };
  }
  if (entries.length === 0) {
    return { valid: true, length: 0, brokenIndex: -1, reason: null };
  }

  let expectedPrevHash = GENESIS_HASH;

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (!entry || typeof entry !== 'object') {
      return { valid: false, length: entries.length, brokenIndex: i, reason: 'Malformed entry' };
    }
    if (entry.index !== i) {
      return {
        valid: false,
        length: entries.length,
        brokenIndex: i,
        reason: `Index mismatch at ${i}: got ${entry.index}`,
      };
    }
    if (entry.prevHash !== expectedPrevHash) {
      return {
        valid: false,
        length: entries.length,
        brokenIndex: i,
        reason: `Previous hash mismatch at index ${i}`,
      };
    }
    const recomputed = computeChainHash(entry.prevHash, entry.index, entry.timestamp, entry.payload);
    if (!constantTimeEqual(recomputed, entry.hash)) {
      return {
        valid: false,
        length: entries.length,
        brokenIndex: i,
        reason: `Hash tamper detected at index ${i}`,
      };
    }
    expectedPrevHash = entry.hash;
  }

  return { valid: true, length: entries.length, brokenIndex: -1, reason: null };
}
