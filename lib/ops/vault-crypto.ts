import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * Server-only AES-256-GCM helpers for the Ops password vault.
 *
 * Env: VAULT_MASTER_KEY — base64-encoded 32-byte key.
 * Generate: `openssl rand -base64 32`
 * Set in Vercel (Production/Preview) as a secret; never expose to the client.
 */

export const VAULT_KEY_VERSION = 1;

export type EncryptedSecret = {
  ciphertext: Buffer;
  iv: Buffer;
  authTag: Buffer;
  keyVersion: number;
};

function readMasterKey(): Buffer {
  const raw = process.env.VAULT_MASTER_KEY?.trim();
  if (!raw) {
    throw new Error('VAULT_MASTER_KEY is not configured');
  }
  let key: Buffer;
  try {
    key = Buffer.from(raw, 'base64');
  } catch {
    throw new Error('VAULT_MASTER_KEY is invalid');
  }
  if (key.length !== 32) {
    throw new Error('VAULT_MASTER_KEY must decode to 32 bytes');
  }
  return key;
}

export function encryptSecret(plain: string): EncryptedSecret {
  const key = readMasterKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return { ciphertext, iv, authTag, keyVersion: VAULT_KEY_VERSION };
}

export function decryptSecret(input: {
  ciphertext: Buffer;
  iv: Buffer;
  authTag: Buffer;
}): string {
  const key = readMasterKey();
  const decipher = createDecipheriv('aes-256-gcm', key, input.iv);
  decipher.setAuthTag(input.authTag);
  const plain = Buffer.concat([decipher.update(input.ciphertext), decipher.final()]);
  return plain.toString('utf8');
}

/** PostgREST bytea param as hex. */
export function toByteaHex(buf: Buffer): string {
  return `\\x${buf.toString('hex')}`;
}

/** Normalize bytea values returned by PostgREST / drivers. */
export function fromBytea(value: unknown): Buffer {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);
  if (typeof value === 'string') {
    if (value.startsWith('\\x') || value.startsWith('\\X')) {
      return Buffer.from(value.slice(2), 'hex');
    }
    if (/^[0-9a-fA-F]+$/.test(value) && value.length % 2 === 0) {
      return Buffer.from(value, 'hex');
    }
    return Buffer.from(value, 'base64');
  }
  throw new Error('Invalid bytea value');
}
