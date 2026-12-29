import { PLAY_MODE_CATALOG, type PlayMode, type PlayModeDescriptor } from '@thanhgaming/contracts';
import { z } from 'zod';

const OptionalTrimmedString = z
  .string()
  .optional()
  .transform((val) => {
    const trimmed = val?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : undefined;
  });

const OptionalUrlSchema = OptionalTrimmedString.pipe(z.string().url().optional());

const WebEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: OptionalTrimmedString.default('http://localhost:3000').pipe(
    z.string().url(),
  ),
  NEXT_PUBLIC_API_URL: OptionalUrlSchema,
  NEXT_PUBLIC_API_BASE_URL: OptionalUrlSchema,
  NEXT_PUBLIC_WS_URL: OptionalUrlSchema,
  NEXT_PUBLIC_SOCKET_URL: OptionalUrlSchema,
  NEXT_PUBLIC_SUPABASE_URL: OptionalUrlSchema,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: OptionalTrimmedString,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: OptionalTrimmedString,
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: OptionalTrimmedString,
});

export interface WebPublicEnv {
  readonly appUrl: string;
  readonly apiBaseUrl: string;
  readonly socketUrl: string;
  readonly supabaseUrl: string | undefined;
  readonly supabasePublishableKey: string | undefined;
  readonly isSupabaseConfigured: boolean;
  readonly turnstileSiteKey: string | undefined;
}

function isPlaceholder(value: string | undefined): boolean {
  if (!value) {
    return true;
  }
  return (
    value.includes('YOUR_PROJECT.supabase.co') ||
    value.includes('YOUR_SUPABASE_PUBLISHABLE') ||
    value === 'your_site_key'
  );
}

function normalizeApiBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.replace(/\/+$/, '');
  return trimmed.endsWith('/api/v1') ? trimmed : `${trimmed}/api/v1`;
}

export function validateWebEnv(rawEnv: Record<string, string | undefined>): WebPublicEnv {
  const parsed = WebEnvSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid web public environment configuration (${details})`);
  }

  const env = parsed.data;
  const rawApi =
    env.NEXT_PUBLIC_API_BASE_URL ?? env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';
  const rawSocket =
    env.NEXT_PUBLIC_WS_URL ??
    env.NEXT_PUBLIC_SOCKET_URL ??
    rawApi.replace(/\/+$/, '').replace(/\/api\/v1$/, '');
  const publishableKey =
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const isSupabaseConfigured =
    !isPlaceholder(env.NEXT_PUBLIC_SUPABASE_URL) && !isPlaceholder(publishableKey);

  return {
    appUrl: env.NEXT_PUBLIC_APP_URL.replace(/\/+$/, ''),
    apiBaseUrl: normalizeApiBaseUrl(rawApi),
    socketUrl: rawSocket.replace(/\/+$/, ''),
    supabaseUrl: isSupabaseConfigured ? env.NEXT_PUBLIC_SUPABASE_URL : undefined,
    supabasePublishableKey: isSupabaseConfigured ? publishableKey : undefined,
    isSupabaseConfigured,
    turnstileSiteKey: !isPlaceholder(env.NEXT_PUBLIC_TURNSTILE_SITE_KEY)
      ? env.NEXT_PUBLIC_TURNSTILE_SITE_KEY
      : undefined,
  };
}

let cachedWebEnv: WebPublicEnv | undefined;

export function getWebEnv(): WebPublicEnv {
  if (!cachedWebEnv) {
    cachedWebEnv = validateWebEnv({
      NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
      NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
      NEXT_PUBLIC_API_BASE_URL: process.env.NEXT_PUBLIC_API_BASE_URL,
      NEXT_PUBLIC_WS_URL: process.env.NEXT_PUBLIC_WS_URL,
      NEXT_PUBLIC_SOCKET_URL: process.env.NEXT_PUBLIC_SOCKET_URL,
      NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      NEXT_PUBLIC_TURNSTILE_SITE_KEY: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
    });
  }
  return cachedWebEnv;
}

export function getPlayModeDescriptor(playMode: PlayMode): PlayModeDescriptor {
  const match = PLAY_MODE_CATALOG.find((item) => item.playMode === playMode);
  if (!match) {
    throw new Error(`Unsupported playMode: ${playMode}`);
  }
  return match;
}
