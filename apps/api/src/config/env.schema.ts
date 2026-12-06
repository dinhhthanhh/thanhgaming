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

export function containsPlaceholderValue(value: string | undefined): boolean {
  if (!value || value.trim().length === 0) {
    return true;
  }
  return PLACEHOLDER_MARKERS.some((marker) => value.includes(marker));
}

function normalizeOriginUrl(rawOrigin: string): string {
  const parsed = new URL(rawOrigin);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported CORS origin protocol: ${parsed.protocol}`);
  }
  return `${parsed.protocol}//${parsed.host}`;
}

function parseCombinedOrigins(sources: readonly (string | undefined)[]): string[] {
  const collected = new Set<string>();

  for (const rawSource of sources) {
    if (!rawSource) {
      continue;
    }
    const items = rawSource
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0);

    for (const origin of items) {
      collected.add(normalizeOriginUrl(origin));
    }
  }

  if (collected.size === 0) {
    collected.add('http://localhost:3000');
  }

  return [...collected];
}

const RawApiEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  FRONTEND_URL: z.string().optional(),
  ALLOWED_ORIGINS: z.string().optional(),
  CORS_ORIGINS: z.string().optional(),
  DATABASE_URL: z.string().optional(),
  DIRECT_URL: z.string().optional(),
  SUPABASE_URL: z.string().url().optional(),
  SUPABASE_PUBLISHABLE_KEY: z.string().optional(),
  SUPABASE_SECRET_KEY: z.string().optional(),
  SUPABASE_JWKS_URL: z.string().url().optional(),
  SUPABASE_JWT_ISSUER: z.string().url().optional(),
  GUEST_JWT_SECRET: z.string().optional(),
  GUEST_SESSION_TTL_SECONDS: z.coerce.number().int().min(60).max(2_592_000).default(86_400),
  COOKIE_DOMAIN: z.string().min(1).default('localhost'),
  TURNSTILE_SECRET_KEY: z.string().optional(),
  SENTRY_DSN: z.string().optional(),
  REDIS_URL: z.string().optional(),
});

export interface ApiEnvConfig {
  readonly nodeEnv: 'development' | 'test' | 'production';
  readonly port: number;
  readonly corsOrigins: readonly string[];
  readonly databaseUrl: string | undefined;
  readonly directUrl: string | undefined;
  readonly isDatabaseConfigured: boolean;
  readonly supabaseUrl: string | undefined;
  readonly supabasePublishableKey: string | undefined;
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

/**
 * Validates raw process environment variables without ever echoing secret values
 * in thrown error messages.
 */
export function validateApiEnv(rawEnv: Record<string, unknown>): ApiEnvConfig {
  const normalized: Record<string, unknown> = { ...rawEnv };
  for (const optionalKey of [
    'FRONTEND_URL',
    'ALLOWED_ORIGINS',
    'CORS_ORIGINS',
    'DATABASE_URL',
    'DIRECT_URL',
    'SUPABASE_URL',
    'SUPABASE_PUBLISHABLE_KEY',
    'SUPABASE_SECRET_KEY',
    'SUPABASE_JWKS_URL',
    'SUPABASE_JWT_ISSUER',
    'GUEST_JWT_SECRET',
    'TURNSTILE_SECRET_KEY',
    'SENTRY_DSN',
    'REDIS_URL',
  ]) {
    if (typeof normalized[optionalKey] === 'string' && normalized[optionalKey].trim() === '') {
      normalized[optionalKey] = undefined;
    }
  }

  const parsedResult = RawApiEnvSchema.safeParse(normalized);
  if (!parsedResult.success) {
    const fieldSummary = parsedResult.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid API environment configuration (${fieldSummary})`);
  }

  const env = parsedResult.data;

  let corsOrigins: string[];
  try {
    corsOrigins = parseCombinedOrigins([env.CORS_ORIGINS, env.ALLOWED_ORIGINS, env.FRONTEND_URL]);
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Invalid origin URL';
    throw new Error(`Invalid API environment configuration (CORS/ALLOWED_ORIGINS: ${reason})`);
  }

  const isDatabaseConfigured =
    typeof env.DATABASE_URL === 'string' &&
    (env.DATABASE_URL.startsWith('postgresql://') || env.DATABASE_URL.startsWith('postgres://')) &&
    !containsPlaceholderValue(env.DATABASE_URL);

  if (
    env.DATABASE_URL !== undefined &&
    !env.DATABASE_URL.startsWith('postgresql://') &&
    !env.DATABASE_URL.startsWith('postgres://')
  ) {
    throw new Error(
      'Invalid API environment configuration (DATABASE_URL: must use postgresql:// or postgres:// scheme)',
    );
  }

  const resolvedSupabaseUrl =
    env.SUPABASE_URL && !containsPlaceholderValue(env.SUPABASE_URL)
      ? env.SUPABASE_URL.replace(/\/+$/, '')
      : undefined;

  const resolvedJwksUrl =
    env.SUPABASE_JWKS_URL && !containsPlaceholderValue(env.SUPABASE_JWKS_URL)
      ? env.SUPABASE_JWKS_URL
      : resolvedSupabaseUrl
        ? `${resolvedSupabaseUrl}/auth/v1/.well-known/jwks.json`
        : undefined;

  const resolvedJwtIssuer =
    env.SUPABASE_JWT_ISSUER && !containsPlaceholderValue(env.SUPABASE_JWT_ISSUER)
      ? env.SUPABASE_JWT_ISSUER
      : resolvedSupabaseUrl
        ? `${resolvedSupabaseUrl}/auth/v1`
        : undefined;

  if (env.NODE_ENV === 'production') {
    const missingProdFields: string[] = [];

    if (!isDatabaseConfigured) {
      missingProdFields.push('DATABASE_URL (valid non-placeholder PostgreSQL URL required)');
    }
    if (!resolvedSupabaseUrl) {
      missingProdFields.push('SUPABASE_URL');
    }
    if (
      !env.GUEST_JWT_SECRET ||
      containsPlaceholderValue(env.GUEST_JWT_SECRET) ||
      env.GUEST_JWT_SECRET.length < 32
    ) {
      missingProdFields.push('GUEST_JWT_SECRET (minimum 32 non-placeholder characters required)');
    }

    if (missingProdFields.length > 0) {
      throw new Error(
        `Invalid production API environment configuration: ${missingProdFields.join(', ')}`,
      );
    }
  }

  const guestJwtSecret =
    env.GUEST_JWT_SECRET && !containsPlaceholderValue(env.GUEST_JWT_SECRET)
      ? env.GUEST_JWT_SECRET
      : 'dev-only-ephemeral-guest-secret-not-for-production';

  return {
    nodeEnv: env.NODE_ENV,
    port: env.PORT,
    corsOrigins,
    databaseUrl: isDatabaseConfigured ? env.DATABASE_URL : undefined,
    directUrl:
      env.DIRECT_URL && !containsPlaceholderValue(env.DIRECT_URL) ? env.DIRECT_URL : undefined,
    isDatabaseConfigured,
    supabaseUrl: resolvedSupabaseUrl,
    supabasePublishableKey:
      env.SUPABASE_PUBLISHABLE_KEY && !containsPlaceholderValue(env.SUPABASE_PUBLISHABLE_KEY)
        ? env.SUPABASE_PUBLISHABLE_KEY
        : undefined,
    hasSupabaseSecretKey:
      Boolean(env.SUPABASE_SECRET_KEY) && !containsPlaceholderValue(env.SUPABASE_SECRET_KEY),
    supabaseJwksUrl: resolvedJwksUrl,
    supabaseJwtIssuer: resolvedJwtIssuer,
    guestJwtSecret,
    guestSessionTtlSeconds: env.GUEST_SESSION_TTL_SECONDS,
    cookieDomain: env.COOKIE_DOMAIN,
    turnstileSecretKey:
      env.TURNSTILE_SECRET_KEY && !containsPlaceholderValue(env.TURNSTILE_SECRET_KEY)
        ? env.TURNSTILE_SECRET_KEY
        : undefined,
    sentryDsn: env.SENTRY_DSN,
  };
}
