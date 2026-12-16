import type { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../../../config/configuration.js';
import { MfaCryptoService } from './mfa-crypto.service.js';

function service(keyMaterial = 'k'.repeat(32)): MfaCryptoService {
  const config = {
    get: () => ({ keyMaterial, issuer: 'Test' }),
  } as unknown as ConfigService<AppConfig, true>;
  return new MfaCryptoService(config);
}

const USER_A = '6f1d8a43-0000-4000-8000-000000000001';
const USER_B = '6f1d8a43-0000-4000-8000-000000000002';

describe('MfaCryptoService', () => {
  it('encrypts with a random IV and decrypts for the same user', () => {
    const crypto = service();
    const first = crypto.encryptSecret('JBSWY3DPEHPK3PXP', USER_A);
    const second = crypto.encryptSecret('JBSWY3DPEHPK3PXP', USER_A);

    expect(first).not.toBe(second);
    expect(first).not.toContain('JBSWY3DPEHPK3PXP');
    expect(crypto.decryptSecret(first, USER_A)).toBe('JBSWY3DPEHPK3PXP');
  });

  it('refuses a secret moved to another user, tampered with, or read with another key', () => {
    const crypto = service();
    const encrypted = crypto.encryptSecret('JBSWY3DPEHPK3PXP', USER_A);
    const [version, iv, tag, data] = encrypted.split('.') as [string, string, string, string];
    const flipped = `${data.startsWith('A') ? 'B' : 'A'}${data.slice(1)}`;

    expect(() => crypto.decryptSecret(encrypted, USER_B)).toThrow();
    expect(() => crypto.decryptSecret([version, iv, tag, flipped].join('.'), USER_A)).toThrow();
    expect(() => service('o'.repeat(32)).decryptSecret(encrypted, USER_A)).toThrow();
    expect(() => crypto.decryptSecret('v0.a.b.c', USER_A)).toThrow();
  });

  it('hashes recovery codes per user with a key', () => {
    const crypto = service();
    const hash = crypto.hashRecoveryCode('ABCDEFGHIJ', USER_A);

    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(crypto.hashRecoveryCode('ABCDEFGHIJ', USER_A)).toBe(hash);
    expect(crypto.hashRecoveryCode('ABCDEFGHIJ', USER_B)).not.toBe(hash);
    expect(service('o'.repeat(32)).hashRecoveryCode('ABCDEFGHIJ', USER_A)).not.toBe(hash);
  });
});
