import { afterEach, describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret, fromBytea, toByteaHex } from '@/lib/ops/vault-crypto';

const KEY = Buffer.alloc(32, 7).toString('base64');

describe('vault-crypto', () => {
  afterEach(() => {
    delete process.env.VAULT_MASTER_KEY;
  });

  it('round-trips a secret', () => {
    process.env.VAULT_MASTER_KEY = KEY;
    const encrypted = encryptSecret('s3cret-value');
    expect(encrypted.iv).toHaveLength(12);
    expect(encrypted.authTag).toHaveLength(16);
    expect(decryptSecret(encrypted)).toBe('s3cret-value');
  });

  it('round-trips bytea hex encoding', () => {
    process.env.VAULT_MASTER_KEY = KEY;
    const encrypted = encryptSecret('hola');
    const restored = {
      ciphertext: fromBytea(toByteaHex(encrypted.ciphertext)),
      iv: fromBytea(toByteaHex(encrypted.iv)),
      authTag: fromBytea(toByteaHex(encrypted.authTag)),
    };
    expect(decryptSecret(restored)).toBe('hola');
  });

  it('fails without VAULT_MASTER_KEY', () => {
    expect(() => encryptSecret('x')).toThrow(/VAULT_MASTER_KEY/);
  });
});
