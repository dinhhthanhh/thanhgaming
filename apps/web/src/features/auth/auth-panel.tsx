'use client';

import { DisplayNameSchema, type PlayerIdentity } from '@thanhgaming/contracts';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Globe,
  Loader2,
  LogOut,
  Save,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { ApiClientError, fetchMe, revokeCurrentSession, updateMyProfile } from '@/lib/api-client';
import {
  getAccountUserEmail,
  signInWithGoogle,
  signInWithPassword,
  signOutSupabase,
  signUpWithPassword,
  subscribeAuthChanges,
} from '@/lib/supabase-auth';

interface AuthPanelProps {
  readonly isSupabaseConfigured: boolean;
}

export function AuthPanel({ isSupabaseConfigured }: AuthPanelProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawNext = searchParams.get('next');
  const nextPath = rawNext && rawNext.startsWith('/') ? rawNext : '/rooms/new';

  const [identity, setIdentity] = useState<PlayerIdentity | null>(null);
  const [accountEmail, setAccountEmail] = useState<string | null>(null);
  const [isLoadingIdentity, setIsLoadingIdentity] = useState(true);

  const [authTab, setAuthTab] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [signupDisplayName, setSignupDisplayName] = useState('');
  const [isSubmittingAuth, setIsSubmittingAuth] = useState(false);

  const [profileName, setProfileName] = useState('');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  const [feedback, setFeedback] = useState<{
    readonly kind: 'success' | 'error';
    readonly message: string;
  } | null>(null);

  const loadIdentity = useCallback(async (signal?: AbortSignal) => {
    try {
      const [me, emailAddr] = await Promise.all([fetchMe(signal), getAccountUserEmail()]);
      setIdentity(me);
      setAccountEmail(emailAddr);
      if (me) {
        setProfileName(me.displayName);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Không thể tải thông tin phiên hiện tại.',
      });
    } finally {
      setIsLoadingIdentity(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const syncInitial = async () => {
      try {
        const [me, emailAddr] = await Promise.all([
          fetchMe(controller.signal),
          getAccountUserEmail(),
        ]);
        setIdentity(me);
        setAccountEmail(emailAddr);
        if (me) {
          setProfileName(me.displayName);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        setFeedback({
          kind: 'error',
          message: err instanceof Error ? err.message : 'Không thể tải thông tin phiên hiện tại.',
        });
      } finally {
        setIsLoadingIdentity(false);
      }
    };

    void syncInitial();
    const unsubscribe = subscribeAuthChanges(() => {
      void loadIdentity();
    });
    return () => {
      controller.abort();
      unsubscribe();
    };
  }, [loadIdentity]);

  const handleAuthSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback(null);
    setIsSubmittingAuth(true);

    try {
      const trimmedEmail = email.trim();
      if (authTab === 'signin') {
        await signInWithPassword(trimmedEmail, password);
        await loadIdentity();
        setFeedback({ kind: 'success', message: 'Đăng nhập thành công.' });
        if (rawNext && rawNext.startsWith('/')) {
          router.push(nextPath);
        }
      } else {
        const parsedName = DisplayNameSchema.safeParse(signupDisplayName);
        if (!parsedName.success) {
          setFeedback({
            kind: 'error',
            message: parsedName.error.issues[0]?.message ?? 'Tên hiển thị không hợp lệ.',
          });
          return;
        }
        const result = await signUpWithPassword(trimmedEmail, password, parsedName.data);
        if (result.requiresEmailConfirmation) {
          setFeedback({
            kind: 'success',
            message:
              'Đăng ký thành công! Vui lòng kiểm tra hộp thư email để xác nhận tài khoản trước khi đăng nhập.',
          });
        } else {
          await loadIdentity();
          setFeedback({ kind: 'success', message: 'Tạo tài khoản và đăng nhập thành công.' });
        }
      }
      setPassword('');
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Thao tác xác thực thất bại.',
      });
    } finally {
      setIsSubmittingAuth(false);
    }
  };

  const handleGoogleLogin = async () => {
    setFeedback(null);
    setIsSubmittingAuth(true);
    try {
      await signInWithGoogle(nextPath);
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Không thể khởi tạo đăng nhập Google.',
      });
      setIsSubmittingAuth(false);
    }
  };

  const handleUpdateProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback(null);
    const parsedName = DisplayNameSchema.safeParse(profileName);
    if (!parsedName.success) {
      setFeedback({
        kind: 'error',
        message: parsedName.error.issues[0]?.message ?? 'Tên hiển thị không hợp lệ.',
      });
      return;
    }

    setIsSavingProfile(true);
    try {
      const updated = await updateMyProfile({ displayName: parsedName.data });
      setIdentity(updated);
      setProfileName(updated.displayName);
      setFeedback({ kind: 'success', message: 'Đã cập nhật hồ sơ người chơi.' });
    } catch (err) {
      setFeedback({
        kind: 'error',
        message:
          err instanceof ApiClientError ? err.message : 'Không thể cập nhật tên hiển thị lúc này.',
      });
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleSignOut = async () => {
    setFeedback(null);
    setIsSigningOut(true);
    try {
      await Promise.all([signOutSupabase(), revokeCurrentSession().catch(() => undefined)]);
      setIdentity(null);
      setAccountEmail(null);
      setProfileName('');
      setFeedback({ kind: 'success', message: 'Đã đăng xuất và thu hồi phiên hiện tại.' });
    } finally {
      setIsSigningOut(false);
    }
  };

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          role="alert"
          className={`flex items-start gap-2.5 rounded-2xl border p-4 text-sm ${
            feedback.kind === 'success'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
          }`}
        >
          {feedback.kind === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Current Session Card */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <UserCheck className="h-5 w-5 text-indigo-400" />
            <h2 className="text-lg font-semibold text-white">Phiên định danh hiện tại</h2>
          </div>

          {identity && (
            <button
              type="button"
              onClick={() => void handleSignOut()}
              disabled={isSigningOut}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-50"
            >
              {isSigningOut ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <LogOut className="h-3.5 w-3.5" />
              )}
              Đăng xuất phiên
            </button>
          )}
        </div>

        {isLoadingIdentity ? (
          <div className="mt-4 flex items-center gap-2 text-sm text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
            Đang đồng bộ danh tính với máy chủ...
          </div>
        ) : identity ? (
          <div className="mt-4 space-y-5">
            <div className="grid gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4 sm:grid-cols-3">
              <div>
                <p className="text-xs text-slate-400">Loại danh tính</p>
                <p className="mt-1 text-sm font-semibold text-white">
                  {identity.isGuest ? 'Khách mời (Guest Cookie)' : 'Tài khoản Host / Player'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-400">Email xác thực</p>
                <p className="mt-1 truncate text-sm font-medium text-slate-200">
                  {accountEmail ?? 'Không áp dụng (Guest)'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-400">Mã định danh Player</p>
                <code className="mt-1 block truncate text-xs text-indigo-300">{identity.id}</code>
              </div>
            </div>

            <form
              onSubmit={(e) => void handleUpdateProfile(e)}
              className="flex flex-wrap items-end gap-3"
            >
              <div className="min-w-[220px] flex-1">
                <label
                  htmlFor="profile-display-name"
                  className="block text-xs font-medium text-slate-300"
                >
                  Tên hiển thị trong phòng (1–32 ký tự)
                </label>
                <input
                  id="profile-display-name"
                  type="text"
                  maxLength={32}
                  required
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white outline-none transition focus:border-indigo-400"
                />
              </div>

              <button
                type="submit"
                disabled={isSavingProfile || profileName.trim() === identity.displayName}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-700 disabled:opacity-50"
              >
                {isSavingProfile ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                Lưu tên hiển thị
              </button>
            </form>

            {!identity.isGuest && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-4">
                <div className="flex items-center gap-2 text-sm text-indigo-200">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-indigo-300" />
                  Tài khoản của bạn đủ điều kiện làm Chủ phòng (Host) để mở giải đấu.
                </div>
                <Link
                  href={nextPath}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-400"
                >
                  Tiếp tục tới {nextPath === '/rooms/new' ? 'Tạo phòng' : nextPath}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            )}
          </div>
        ) : (
          <p className="mt-3 text-sm text-slate-400">
            Bạn chưa đăng nhập tài khoản. Người chơi có thể{' '}
            <Link
              href="/join"
              className="font-medium text-emerald-300 underline hover:text-emerald-200"
            >
              vào phòng ngay với tư cách Khách (Guest)
            </Link>{' '}
            mà không cần đăng ký, hoặc đăng nhập bên dưới để tạo và quản trị phòng thi đấu.
          </p>
        )}
      </section>

      {/* Host Login / Signup Section */}
      {(!identity || identity.isGuest) && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
            <div>
              <h2 className="text-lg font-semibold text-white">
                Xác thực Tài khoản Host / Người chơi
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Bắt buộc đối với Chủ phòng (Host) tạo phòng hoặc Đồng quản trị (Co-host).
              </p>
            </div>

            <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setAuthTab('signin');
                  setFeedback(null);
                }}
                className={`rounded-lg px-3 py-1.5 transition ${
                  authTab === 'signin'
                    ? 'bg-indigo-500 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Đăng nhập
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('signup');
                  setFeedback(null);
                }}
                className={`rounded-lg px-3 py-1.5 transition ${
                  authTab === 'signup'
                    ? 'bg-indigo-500 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Đăng ký mới
              </button>
            </div>
          </div>

          {!isSupabaseConfigured ? (
            <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
              Chưa cấu hình biến môi trường <code>NEXT_PUBLIC_SUPABASE_URL</code> và{' '}
              <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code>.
            </div>
          ) : (
            <div className="mt-5 grid gap-6 lg:grid-cols-12">
              <form onSubmit={(e) => void handleAuthSubmit(e)} className="space-y-4 lg:col-span-7">
                {authTab === 'signup' && (
                  <div>
                    <label
                      htmlFor="signup-name"
                      className="block text-xs font-medium text-slate-300"
                    >
                      Tên hiển thị (1–32 ký tự)
                    </label>
                    <input
                      id="signup-name"
                      type="text"
                      required
                      maxLength={32}
                      placeholder="VD: Minh Host"
                      value={signupDisplayName}
                      onChange={(e) => setSignupDisplayName(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-indigo-400"
                    />
                  </div>
                )}

                <div>
                  <label htmlFor="auth-email" className="block text-xs font-medium text-slate-300">
                    Địa chỉ Email
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="ban@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-indigo-400"
                  />
                </div>

                <div>
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Mật khẩu (tối thiểu 6 ký tự)
                  </label>
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={6}
                    autoComplete={authTab === 'signin' ? 'current-password' : 'new-password'}
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-indigo-400"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmittingAuth}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-400 disabled:opacity-50"
                >
                  {isSubmittingAuth && <Loader2 className="h-4 w-4 animate-spin" />}
                  {authTab === 'signin' ? 'Đăng nhập bằng Email' : 'Tạo tài khoản Host'}
                </button>
              </form>

              <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-950/60 p-5 lg:col-span-5">
                <div className="space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Đăng nhập nhanh một chạm
                  </p>
                  <p className="text-xs leading-relaxed text-slate-300">
                    Sử dụng Google OAuth thông qua Supabase Auth (xác thực chữ ký bất đối xứng JWKS
                    ES256 trên máy chủ API).
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleGoogleLogin()}
                    disabled={isSubmittingAuth}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:border-slate-600 hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Globe className="h-4 w-4 text-indigo-300" />
                    Tiếp tục với Google
                  </button>
                </div>

                <p className="mt-4 text-[11px] leading-relaxed text-slate-500">
                  Mật khẩu tài khoản do Supabase Auth quản lý; ứng dụng không bao giờ lưu trữ mật
                  khẩu gốc hoặc khóa bí mật ở trình duyệt.
                </p>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
