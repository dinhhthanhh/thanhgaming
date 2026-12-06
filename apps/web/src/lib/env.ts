import { PLAY_MODE_CATALOG, type PlayMode, type PlayModeDescriptor } from '@thanhgaming/contracts';
import { z } from 'zod';

const WebEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.string().url().default('http://localhost:3000'),
  NEXT_PUBLIC_API_URL: z.string().url().optional(),
  NEXT_PUBLIC_API_BASE_URL: z.string().url().optional(),
  NEXT_PUBLIC_WS_URL: z.string().url().optional(),
  NEXT_PUBLIC_SOCKET_URL: z.string().url().optional(),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().optional(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().optional(),
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().optional(),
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
  if (!value || value.trim().length === 0) {
    return true;
  }
  return (
    value.includes('YOUR_PROJECT.supabase.co') ||
    value.includes('YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY') ||
    value.includes('YOUR_SUPABASE_PUBLISHABLE_KEY') ||
    value === 'your_site_key'
  );
}

function normalizeApiBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.replace(/\/+$/, '');
  return trimmed.endsWith('/api/v1') ? trimmed : `${trimmed}/api/v1`;
}

export function validateWebEnv(rawEnv: Record<string, string | undefined>): WebPublicEnv {
  const cleaned: Record<string, string | undefined> = {
    NEXT_PUBLIC_APP_URL: rawEnv['NEXT_PUBLIC_APP_URL']?.trim() || undefined,
    NEXT_PUBLIC_API_URL: rawEnv['NEXT_PUBLIC_API_URL']?.trim() || undefined,
    NEXT_PUBLIC_API_BASE_URL: rawEnv['NEXT_PUBLIC_API_BASE_URL']?.trim() || undefined,
    NEXT_PUBLIC_WS_URL: rawEnv['NEXT_PUBLIC_WS_URL']?.trim() || undefined,
    NEXT_PUBLIC_SOCKET_URL: rawEnv['NEXT_PUBLIC_SOCKET_URL']?.trim() || undefined,
    NEXT_PUBLIC_SUPABASE_URL: rawEnv['NEXT_PUBLIC_SUPABASE_URL']?.trim() || undefined,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: rawEnv['NEXT_PUBLIC_SUPABASE_ANON_KEY']?.trim() || undefined,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
      rawEnv['NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY']?.trim() || undefined,
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: rawEnv['NEXT_PUBLIC_TURNSTILE_SITE_KEY']?.trim() || undefined,
  };

  const parsed = WebEnvSchema.safeParse(cleaned);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid web public environment configuration (${details})`);
  }

  const rawApi =
    parsed.data.NEXT_PUBLIC_API_BASE_URL ??
    parsed.data.NEXT_PUBLIC_API_URL ??
    'http://localhost:4000/api/v1';

  const rawSocket =
    parsed.data.NEXT_PUBLIC_WS_URL ?? parsed.data.NEXT_PUBLIC_SOCKET_URL ?? 'http://localhost:4000';

  const resolvedPublishableKey =
    parsed.data.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? parsed.data.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  const supabaseConfigured =
    !isPlaceholder(parsed.data.NEXT_PUBLIC_SUPABASE_URL) && !isPlaceholder(resolvedPublishableKey);

  return {
    appUrl: parsed.data.NEXT_PUBLIC_APP_URL.replace(/\/+$/, ''),
    apiBaseUrl: normalizeApiBaseUrl(rawApi),
    socketUrl: rawSocket.replace(/\/+$/, ''),
    supabaseUrl: supabaseConfigured ? parsed.data.NEXT_PUBLIC_SUPABASE_URL : undefined,
    supabasePublishableKey: supabaseConfigured ? resolvedPublishableKey : undefined,
    isSupabaseConfigured: supabaseConfigured,
    turnstileSiteKey: !isPlaceholder(parsed.data.NEXT_PUBLIC_TURNSTILE_SITE_KEY)
      ? parsed.data.NEXT_PUBLIC_TURNSTILE_SITE_KEY
      : undefined,
  };
}

export function getWebEnv(): WebPublicEnv {
  return validateWebEnv({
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

export function getPlayModeDescriptor(playMode: PlayMode): PlayModeDescriptor {
  const match = PLAY_MODE_CATALOG.find((item) => item.playMode === playMode);
  if (!match) {
    throw new Error(`Unsupported playMode: ${playMode}`);
  }
  return match;
}
