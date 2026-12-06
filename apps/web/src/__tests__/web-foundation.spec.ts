import { describe, expect, it } from 'vitest';
import { getPlayModeDescriptor, validateWebEnv } from '../lib/env';

describe('apps/web foundation utilities', () => {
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

  it('normalizes trailing slashes and marks real Supabase config as active', () => {
    const env = validateWebEnv({
      NEXT_PUBLIC_APP_URL: 'https://arena.example.com/',
      NEXT_PUBLIC_API_BASE_URL: 'https://api.example.com/api/v1/',
      NEXT_PUBLIC_SOCKET_URL: 'https://api.example.com/',
      NEXT_PUBLIC_SUPABASE_URL: 'https://abcdefghijklm.supabase.co',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.real-anon-key',
    });

    expect(env.appUrl).toBe('https://arena.example.com');
    expect(env.apiBaseUrl).toBe('https://api.example.com/api/v1');
    expect(env.isSupabaseConfigured).toBe(true);
  });

  it('throws on malformed public URLs', () => {
    expect(() =>
      validateWebEnv({
        NEXT_PUBLIC_API_BASE_URL: 'not-a-valid-url',
      }),
    ).toThrowError(/Invalid web public environment configuration/);
  });

  it('resolves mode descriptors with matching engines', () => {
    expect(getPlayModeDescriptor('head_to_head').engine).toBe('MatchEngine');
    expect(getPlayModeDescriptor('elimination').engine).toBe('EliminationEngine');
    expect(getPlayModeDescriptor('score_attack').engine).toBe('ScoreEngine');
  });
});
