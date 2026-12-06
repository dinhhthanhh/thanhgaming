import { describe, expect, it } from 'vitest';
import { validateApiEnv } from '../config/env.schema.js';

describe('validateApiEnv', () => {
  it('applies safe development defaults and marks placeholder DATABASE_URL as unconfigured', () => {
    const config = validateApiEnv({
      NODE_ENV: 'development',
      DATABASE_URL: 'postgresql://USER:PASSWORD@HOST:6543/postgres?pgbouncer=true',
      GUEST_JWT_SECRET: 'REPLACE_WITH_A_LONG_RANDOM_SECRET',
    });

    expect(config.nodeEnv).toBe('development');
    expect(config.port).toBe(4000);
    expect(config.corsOrigins).toEqual(['http://localhost:3000']);
    expect(config.isDatabaseConfigured).toBe(false);
    expect(config.databaseUrl).toBeUndefined();
  });

  it('recognizes a real PostgreSQL connection URL', () => {
    const config = validateApiEnv({
      NODE_ENV: 'test',
      PORT: '4100',
      CORS_ORIGINS: 'http://localhost:3000, https://app.example.com',
      DATABASE_URL: 'postgresql://postgres:localpass@127.0.0.1:5432/thanhgaming_test',
    });

    expect(config.port).toBe(4100);
    expect(config.corsOrigins).toEqual(['http://localhost:3000', 'https://app.example.com']);
    expect(config.isDatabaseConfigured).toBe(true);
  });

  it('rejects production startup when required secrets or URLs use placeholders without leaking secrets', () => {
    const sampleWeakSecret = 'short-secret-123';

    expect(() =>
      validateApiEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://USER:PASSWORD@HOST:6543/postgres?pgbouncer=true',
        GUEST_JWT_SECRET: sampleWeakSecret,
      }),
    ).toThrowError(/Invalid production API environment configuration/);

    try {
      validateApiEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://USER:PASSWORD@HOST:6543/postgres?pgbouncer=true',
        GUEST_JWT_SECRET: sampleWeakSecret,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      expect(message).not.toContain(sampleWeakSecret);
    }
  });
});
