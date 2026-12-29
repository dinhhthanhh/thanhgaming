import { describe, expect, it } from 'vitest';
import { getPlayModeDescriptor, validateWebEnv } from '../lib/env';
import { computeServerRemainingMs, recordServerNow } from '../lib/server-clock';

describe('apps/web foundation utilities', () => {
  it('compensates for client clock skew when computing server countdown remaining time', () => {
    // Suppose server is at 10:00:30Z while client clock is 25s behind (10:00:05Z)
    const serverIso = '2026-12-29T10:00:30.000Z';
    const clientNowMs = new Date('2026-12-29T10:00:05.000Z').getTime();
    recordServerNow(serverIso, clientNowMs);

    // Deadline is 10:00:45Z (exactly 15,000ms after serverNow)
    const remainingMs = computeServerRemainingMs('2026-12-29T10:00:45.000Z', clientNowMs);
    expect(remainingMs).toBe(15_000);
  });
  it('applies local development defaults and detects placeholder Supabase config', () => {
    const env = validateWebEnv({
      NEXT_PUBLIC_SUPABASE_URL: 'https://YOUR_PROJECT.supabase.co',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY',
    });

    expect(env.appUrl).toBe('http://localhost:3000');
    expect(env.apiBaseUrl).toBe('http://localhost:4000/api/v1');
    expect(env.socketUrl).toBe('http://localhost:4000');
    expect(env.isSupabaseConfigured).toBe(false);
  });

  it('normalizes trailing slashes, supports Vercel NEXT_PUBLIC_API_URL/WS_URL aliases, and marks real Supabase config as active', () => {
    const env = validateWebEnv({
      NEXT_PUBLIC_APP_URL: 'https://arena.example.com/',
      NEXT_PUBLIC_API_URL: 'https://api.example.com/',
      NEXT_PUBLIC_WS_URL: 'https://api.example.com/',
      NEXT_PUBLIC_SUPABASE_URL: 'https://abcdefghijklm.supabase.co',
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_real_key',
      NEXT_PUBLIC_TURNSTILE_SITE_KEY: '0x4AAAAAA_turnstile_site_key',
    });

    expect(env.appUrl).toBe('https://arena.example.com');
    expect(env.apiBaseUrl).toBe('https://api.example.com/api/v1');
    expect(env.socketUrl).toBe('https://api.example.com');
    expect(env.isSupabaseConfigured).toBe(true);
    expect(env.turnstileSiteKey).toBe('0x4AAAAAA_turnstile_site_key');
  });

  it('throws on malformed public URLs', () => {
    expect(() =>
      validateWebEnv({
        NEXT_PUBLIC_API_BASE_URL: 'not-a-valid-url',
      }),
    ).toThrowError(/Invalid web public environment configuration/);
  });

  it('derives socketUrl from NEXT_PUBLIC_API_URL when NEXT_PUBLIC_WS_URL is omitted', () => {
    const env = validateWebEnv({
      NEXT_PUBLIC_API_URL: 'https://render-api.example.com/api/v1',
    });
    expect(env.socketUrl).toBe('https://render-api.example.com');
  });

  it('resolves mode descriptors with matching engines', () => {
    expect(getPlayModeDescriptor('head_to_head').engine).toBe('MatchEngine');
    expect(getPlayModeDescriptor('elimination').engine).toBe('EliminationEngine');
    expect(getPlayModeDescriptor('score_attack').engine).toBe('ScoreEngine');
  });
});
