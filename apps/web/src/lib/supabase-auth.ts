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

let cachedGoogleEnabled: boolean | null = null;

function mapSupabaseAuthError(rawMessage: string): string {
  const lower = rawMessage.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'Email hoặc mật khẩu chưa đúng. Nếu bạn chưa có tài khoản, hãy bấm sang mục "Tạo tài khoản" nhé!';
  }
  if (lower.includes('email not confirmed')) {
    return 'Email này chưa được kích hoạt. Bạn hãy thử tạo lại ở mục "Tạo tài khoản" hoặc kiểm tra hộp thư nhé.';
  }
  if (lower.includes('user already registered') || lower.includes('already been registered')) {
    return 'Email này đã có tài khoản rồi — bạn hãy chuyển sang mục "Đăng nhập" nhé!';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Bạn thao tác hơi nhanh, vui lòng đợi khoảng 1 phút rồi thử lại nhé.';
  }
  if (lower.includes('provider is not enabled')) {
    return 'Đăng nhập Google hiện chưa được bật, bạn vui lòng dùng Email & Mật khẩu nhé.';
  }
  return rawMessage;
}

export async function checkGoogleOAuthEnabled(): Promise<boolean> {
  if (cachedGoogleEnabled !== null) {
    return cachedGoogleEnabled;
  }
  const env = getWebEnv();
  if (!env.isSupabaseConfigured || !env.supabaseUrl || !env.supabasePublishableKey) {
    cachedGoogleEnabled = false;
    return false;
  }
  try {
    const res = await fetch(`${env.supabaseUrl}/auth/v1/settings`, {
      headers: { apikey: env.supabasePublishableKey },
    });
    if (!res.ok) {
      cachedGoogleEnabled = false;
      return false;
    }
    const body = (await res.json()) as {
      readonly external?: { readonly google?: boolean };
    };
    cachedGoogleEnabled = Boolean(body.external?.google);
    return cachedGoogleEnabled;
  } catch {
    cachedGoogleEnabled = false;
    return false;
  }
}

export async function signInWithPassword(email: string, password: string): Promise<void> {
  const client = getSupabaseAuthClient();
  if (!client) {
    throw new Error('Dịch vụ đăng nhập chưa được cấu hình trên môi trường này.');
  }
  const { error } = await client.signInWithPassword({ email, password });
  if (error) {
    throw new Error(mapSupabaseAuthError(error.message));
  }
}

export async function signUpWithPassword(
  email: string,
  password: string,
  displayName: string,
): Promise<{ readonly requiresEmailConfirmation: boolean }> {
  const client = getSupabaseAuthClient();
  if (!client) {
    throw new Error('Dịch vụ đăng nhập chưa được cấu hình trên môi trường này.');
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
    throw new Error(mapSupabaseAuthError(error.message));
  }
  return { requiresEmailConfirmation: !data.session };
}

export async function signInWithGoogle(nextPath = '/rooms/new'): Promise<void> {
  const client = getSupabaseAuthClient();
  if (!client) {
    throw new Error('Dịch vụ đăng nhập chưa được cấu hình trên môi trường này.');
  }
  const safeNext = nextPath.startsWith('/') ? nextPath : '/rooms/new';
  const redirectTo = `${window.location.origin}/auth?next=${encodeURIComponent(safeNext)}`;
  const { data, error } = await client.signInWithOAuth({
    provider: 'google',
    options: { redirectTo },
  });
  if (error) {
    throw new Error(mapSupabaseAuthError(error.message));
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
