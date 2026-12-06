import { describe, expect, it } from 'vitest';
import { validateApiEnv } from '../config/env.config.js';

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

  it('recognizes a real PostgreSQL connection URL and merges FRONTEND_URL / ALLOWED_ORIGINS', () => {
    const config = validateApiEnv({
      NODE_ENV: 'test',
      PORT: '4100',
      FRONTEND_URL: 'https://minigame.vn/',
      ALLOWED_ORIGINS: 'https://minigame.vn, https://www.minigame.vn/',
      DATABASE_URL: 'postgresql://postgres:localpass@127.0.0.1:5432/thanhgaming_test',
      SUPABASE_URL: 'https://frubxhrlgmyalmhxbbxr.supabase.co',
    });

    expect(config.port).toBe(4100);
    expect(config.corsOrigins).toEqual(['https://minigame.vn', 'https://www.minigame.vn']);
    expect(config.isDatabaseConfigured).toBe(true);
    expect(config.supabaseJwksUrl).toBe(
      'https://frubxhrlgmyalmhxbbxr.supabase.co/auth/v1/.well-known/jwks.json',
    );
    expect(config.supabaseJwtIssuer).toBe('https://frubxhrlgmyalmhxbbxr.supabase.co/auth/v1');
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
