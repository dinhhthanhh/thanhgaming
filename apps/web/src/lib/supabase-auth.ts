import { GoTrueClient } from '@supabase/auth-js';
import { getWebEnv } from './env';

let browserAuthClient: GoTrueClient | null | undefined;

export function getSupabaseAuthClient(): GoTrueClient | null {
  if (typeof window === 'undefined') {
    return null;
  }
  if (browserAuthClient !== undefined) {
    return browserAuthClient;
  }

  const env = getWebEnv();
  if (!env.isSupabaseConfigured || !env.supabaseUrl || !env.supabasePublishableKey) {
    browserAuthClient = null;
    return null;
  }

  browserAuthClient = new GoTrueClient({
    url: `${env.supabaseUrl}/auth/v1`,
    headers: {
      apikey: env.supabasePublishableKey,
    },
    storageKey: 'tg_sb_auth',
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: true,
  });

  return browserAuthClient;
}

export async function getAccessToken(): Promise<string | null> {
  const client = getSupabaseAuthClient();
  if (!client) {
    return null;
  }
  const { data } = await client.getSession();
  return data.session?.access_token ?? null;
}

export async function getAccountUserEmail(): Promise<string | null> {
  const client = getSupabaseAuthClient();
  if (!client) {
    return null;
  }
  const { data } = await client.getSession();
  return data.session?.user.email ?? null;
}

export async function signInWithPassword(email: string, password: string): Promise<void> {
  const client = getSupabaseAuthClient();
  if (!client) {
    throw new Error('Supabase Auth chưa được cấu hình trên môi trường này.');
  }
  const { error } = await client.signInWithPassword({ email, password });
  if (error) {
    throw new Error(error.message);
  }
}

export async function signUpWithPassword(
  email: string,
  password: string,
  displayName: string,
): Promise<{ readonly requiresEmailConfirmation: boolean }> {
  const client = getSupabaseAuthClient();
  if (!client) {
    throw new Error('Supabase Auth chưa được cấu hình trên môi trường này.');
  }
  const { data, error } = await client.signUp({
    email,
    password,
    options: {
      data: { display_name: displayName },
      emailRedirectTo: `${window.location.origin}/auth`,
    },
  });
  if (error) {
    throw new Error(error.message);
  }
  return { requiresEmailConfirmation: !data.session };
}

export async function signInWithGoogle(nextPath = '/rooms/new'): Promise<void> {
  const client = getSupabaseAuthClient();
  if (!client) {
    throw new Error('Supabase Auth chưa được cấu hình trên môi trường này.');
  }
  const safeNext = nextPath.startsWith('/') ? nextPath : '/rooms/new';
  const redirectTo = `${window.location.origin}/auth?next=${encodeURIComponent(safeNext)}`;
  const { data, error } = await client.signInWithOAuth({
    provider: 'google',
    options: { redirectTo },
  });
  if (error) {
    throw new Error(error.message);
  }
  if (data.url) {
    window.location.assign(data.url);
  }
}

export async function signOutSupabase(): Promise<void> {
  const client = getSupabaseAuthClient();
  if (!client) {
    return;
  }
  await client.signOut();
}

export function subscribeAuthChanges(onAuthChanged: () => void): () => void {
  const client = getSupabaseAuthClient();
  if (!client) {
    return () => undefined;
  }
  const { data } = client.onAuthStateChange(() => {
    onAuthChanged();
  });
  return () => {
    data.subscription.unsubscribe();
  };
}
