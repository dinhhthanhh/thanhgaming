import { describe, expect, it } from 'vitest';
import { DomainException } from '../common/errors/domain.exception.js';
import { PasswordHasherService } from '../common/security/password-hasher.js';
import { RateLimiterService } from '../common/security/rate-limiter.service.js';

describe('Security utilities — Argon2id & RateLimiter', () => {
  it('hashes and verifies room passwords with native Argon2id and handles concurrency > 4', async () => {
    const hasher = new PasswordHasherService();
    const encoded = await hasher.hashPassword('SecretRoom2026');

    expect(encoded.startsWith('$argon2id$v=19$')).toBe(true);
    expect(await hasher.verifyPassword(encoded, 'SecretRoom2026')).toBe(true);
    expect(await hasher.verifyPassword(encoded, 'WrongPassword')).toBe(false);
    expect(await hasher.verifyPassword('malformed-hash', 'SecretRoom2026')).toBe(false);

    const concurrentHashes = await Promise.all(
      Array.from({ length: 6 }, (_, idx) => hasher.hashPassword(`pass-${idx}`)),
    );
    expect(concurrentHashes).toHaveLength(6);
  });

  it('enforces sliding-window rate limits with 429 RATE_LIMITED', () => {
    const limiter = new RateLimiterService();
    limiter.consumeOrThrow('test:ip:127.0.0.1', 3, 60_000);
    limiter.consumeOrThrow('test:ip:127.0.0.1', 3, 60_000);
    limiter.consumeOrThrow('test:ip:127.0.0.1', 3, 60_000);

    expect(() => limiter.consumeOrThrow('test:ip:127.0.0.1', 3, 60_000)).toThrowError(
      DomainException,
    );
  });
});
