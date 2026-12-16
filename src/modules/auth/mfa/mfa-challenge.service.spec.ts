import type { Redis } from 'ioredis';
import { sha256 } from '../../../common/security/crypto.util.js';
import { MFA_CHALLENGE_TTL_SECONDS, MfaChallengeService } from './mfa-challenge.service.js';

function setup() {
  const pipeline = {
    hset: vi.fn().mockReturnThis(),
    expire: vi.fn().mockReturnThis(),
    exec: vi.fn().mockResolvedValue([]),
  };
  const redis = {
    multi: vi.fn().mockReturnValue(pipeline),
    hgetall: vi.fn().mockResolvedValue({}),
    eval: vi.fn().mockResolvedValue(1),
    del: vi.fn().mockResolvedValue(1),
  };
  return { service: new MfaChallengeService(redis as unknown as Redis), redis, pipeline };
}

describe('MfaChallengeService', () => {
  it('stores only the hash of a random token, with an expiry', async () => {
    const { service, pipeline } = setup();

    const { token, expiresInSeconds } = await service.create({
      userId: 'user-1',
      email: 'budi@example.com',
      epoch: 3,
    });

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(expiresInSeconds).toBe(MFA_CHALLENGE_TTL_SECONDS);
    const key = `auth:mfa-challenge:${sha256(token)}`;
    expect(pipeline.hset).toHaveBeenCalledWith(key, expect.objectContaining({ epoch: '3' }));
    expect(pipeline.expire).toHaveBeenCalledWith(key, MFA_CHALLENGE_TTL_SECONDS);
  });

  it('ignores malformed tokens without asking Redis', async () => {
    const { service, redis } = setup();

    for (const token of [undefined, '', 'short', `${'a'.repeat(43)}*`, 'a'.repeat(44)]) {
      await expect(service.find(token)).resolves.toBeNull();
    }
    expect(redis.hgetall).not.toHaveBeenCalled();
  });

  it('returns a stored challenge and rejects incomplete data', async () => {
    const { service, redis } = setup();
    const token = 'a'.repeat(43);

    redis.hgetall.mockResolvedValueOnce({
      userId: 'u',
      email: 'e@x.io',
      epoch: '2',
      failures: '1',
    });
    await expect(service.find(token)).resolves.toEqual({ userId: 'u', email: 'e@x.io', epoch: 2 });

    redis.hgetall.mockResolvedValueOnce({ userId: 'u', email: 'e@x.io', epoch: 'NaN' });
    await expect(service.find(token)).resolves.toBeNull();
  });

  it('is single use: only the request that deletes the challenge may continue', async () => {
    const { service, redis } = setup();
    const token = 'b'.repeat(43);

    redis.del.mockResolvedValueOnce(1).mockResolvedValueOnce(0);
    await expect(service.consume(token)).resolves.toBe(true);
    await expect(service.consume(token)).resolves.toBe(false);
  });

  it('counts failures with an atomic script that ends the challenge at the limit', async () => {
    const { service, redis } = setup();
    const token = 'c'.repeat(43);

    await service.registerFailure(token);

    expect(redis.eval).toHaveBeenCalledWith(
      expect.stringContaining('HINCRBY'),
      1,
      `auth:mfa-challenge:${sha256(token)}`,
      5,
    );
  });
});
