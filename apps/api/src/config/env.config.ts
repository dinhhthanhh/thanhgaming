import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

const PLACEHOLDER_MARKERS = [
  'YOUR_PROJECT.supabase.co',
  'USER:PASSWORD@HOST',
  '[YOUR-PASSWORD]',
  '[YOUR-DATABASE-PASSWORD]',
  'REPLACE_WITH_A_LONG_RANDOM_SECRET',
  'YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY',
  'YOUR_SUPABASE_PUBLISHABLE_KEY',
] as const;

export function loadLocalEnvFiles(): void {
  if (typeof process.loadEnvFile !== 'function') {
    return;
  }
  const candidates = [
    resolve(process.cwd(), '.env.local'),
    resolve(process.cwd(), '.env'),
    resolve(process.cwd(), '../../.env.local'),
    resolve(process.cwd(), '../../.env'),
  ];
  for (const filePath of candidates) {
    if (existsSync(filePath)) {
      try {
        process.loadEnvFile(filePath);
      } catch {
        // Ignore unreadable optional local env file
      }
    }
  }
}

function cleanValue(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || PLACEHOLDER_MARKERS.some((marker) => trimmed.includes(marker))) {
    return undefined;
  }
  return trimmed;
}

function parseAllowedOrigins(sources: readonly (string | undefined)[]): string[] {
  const origins = new Set<string>();
  for (const raw of sources) {
    if (!raw) {
      continue;
    }
    for (const part of raw.split(',')) {
      const item = part.trim();
      if (!item) {
        continue;
      }
      const parsed = new URL(item);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error(`Unsupported CORS origin protocol: ${parsed.protocol}`);
      }
      origins.add(`${parsed.protocol}//${parsed.host}`);
    }
  }
  if (origins.size === 0) {
    origins.add('http://localhost:3000');
  }
  return [...origins];
}

const RawApiEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).optional(),
  GUEST_SESSION_TTL_SECONDS: z.coerce.number().int().min(60).max(2_592_000).default(86_400),
  COOKIE_DOMAIN: z.string().trim().min(1).default('localhost'),
});

export interface ApiEnvConfig {
  readonly nodeEnv: 'development' | 'test' | 'production';
  readonly port: number;
  readonly trustProxyHops: number;
  readonly corsOrigins: readonly string[];
  readonly databaseUrl: string | undefined;
  readonly directUrl: string | undefined;
  readonly isDatabaseConfigured: boolean;
  readonly supabaseUrl: string | undefined;
  readonly supabasePublishableKey: string | undefined;
  readonly supabaseSecretKey: string | undefined;
  readonly hasSupabaseSecretKey: boolean;
  readonly supabaseJwksUrl: string | undefined;
  readonly supabaseJwtIssuer: string | undefined;
  readonly guestJwtSecret: string;
  readonly guestSessionTtlSeconds: number;
  readonly cookieDomain: string;
  readonly turnstileSecretKey: string | undefined;
  readonly sentryDsn: string | undefined;
}

export const API_ENV_CONFIG = Symbol('API_ENV_CONFIG');

export function validateApiEnv(rawEnv: Record<string, unknown>): ApiEnvConfig {
  const baseParsed = RawApiEnvSchema.safeParse({
    NODE_ENV: rawEnv['NODE_ENV'],
    PORT: rawEnv['PORT'],
    TRUST_PROXY_HOPS: rawEnv['TRUST_PROXY_HOPS'],
    GUEST_SESSION_TTL_SECONDS: rawEnv['GUEST_SESSION_TTL_SECONDS'],
    COOKIE_DOMAIN: cleanValue(rawEnv['COOKIE_DOMAIN']) ?? 'localhost',
  });

  if (!baseParsed.success) {
    const summary = baseParsed.error.issues
      .map((i) => `${i.path.join('.') || 'env'}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid API environment configuration (${summary})`);
  }

  const corsSources = [
    cleanValue(rawEnv['CORS_ORIGINS']),
    cleanValue(rawEnv['ALLOWED_ORIGINS']),
    cleanValue(rawEnv['FRONTEND_URL']),
  ];
  let corsOrigins: string[];
  try {
    corsOrigins = parseAllowedOrigins(corsSources);
  } catch (err) {
    throw new Error(
      `Invalid API environment configuration (CORS/ALLOWED_ORIGINS: ${err instanceof Error ? err.message : 'Invalid URL'})`,
    );
  }

  const rawDbField =
    typeof rawEnv['DATABASE_URL'] === 'string' ? rawEnv['DATABASE_URL'].trim() : '';
  if (
    rawDbField.length > 0 &&
    !rawDbField.startsWith('postgresql://') &&
    !rawDbField.startsWith('postgres://')
  ) {
    throw new Error(
      'Invalid API environment configuration (DATABASE_URL: must use postgresql:// or postgres:// scheme)',
    );
  }

  const databaseUrl = cleanValue(rawEnv['DATABASE_URL']);
  const supabaseRaw = cleanValue(rawEnv['SUPABASE_URL']);
  const supabaseUrl = supabaseRaw ? new URL(supabaseRaw).origin : undefined;
  const supabaseJwksUrl =
    cleanValue(rawEnv['SUPABASE_JWKS_URL']) ??
    (supabaseUrl ? `${supabaseUrl}/auth/v1/.well-known/jwks.json` : undefined);
  const supabaseJwtIssuer =
    cleanValue(rawEnv['SUPABASE_JWT_ISSUER']) ??
    (supabaseUrl ? `${supabaseUrl}/auth/v1` : undefined);
  const guestSecretInput = cleanValue(rawEnv['GUEST_JWT_SECRET']);

  const supabaseSecretKey = cleanValue(rawEnv['SUPABASE_SECRET_KEY']);
  if (baseParsed.data.NODE_ENV === 'production') {
    const missing: string[] = [];
    if (!databaseUrl) {
      missing.push('DATABASE_URL');
    }
    if (!supabaseUrl) {
      missing.push('SUPABASE_URL');
    }
    if (!guestSecretInput || guestSecretInput.length < 32) {
      missing.push('GUEST_JWT_SECRET (>= 32 chars)');
    }
    if (!corsSources.some(Boolean)) {
      missing.push('CORS_ORIGINS/ALLOWED_ORIGINS/FRONTEND_URL');
    }
    if (missing.length > 0) {
      throw new Error(`Invalid production API environment configuration: ${missing.join(', ')}`);
    }
  }

  return {
    nodeEnv: baseParsed.data.NODE_ENV,
    port: baseParsed.data.PORT,
    trustProxyHops:
      baseParsed.data.TRUST_PROXY_HOPS ?? (baseParsed.data.NODE_ENV === 'production' ? 2 : 1),
    corsOrigins,
    databaseUrl,
    directUrl: cleanValue(rawEnv['DIRECT_URL']),
    isDatabaseConfigured: Boolean(databaseUrl),
    supabaseUrl,
    supabasePublishableKey: cleanValue(rawEnv['SUPABASE_PUBLISHABLE_KEY']),
    supabaseSecretKey,
    hasSupabaseSecretKey: Boolean(supabaseSecretKey),
    supabaseJwksUrl,
    supabaseJwtIssuer,
    guestJwtSecret: guestSecretInput ?? 'dev-only-ephemeral-guest-secret-not-for-production',
    guestSessionTtlSeconds: baseParsed.data.GUEST_SESSION_TTL_SECONDS,
    cookieDomain: baseParsed.data.COOKIE_DOMAIN,
    turnstileSecretKey: cleanValue(rawEnv['TURNSTILE_SECRET_KEY']),
    sentryDsn: cleanValue(rawEnv['SENTRY_DSN']),
  };
}
