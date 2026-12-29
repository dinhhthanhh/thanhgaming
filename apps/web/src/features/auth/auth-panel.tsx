'use client';

import {
  DisplayNameSchema,
  type PlayHistoryItem,
  type PlayerIdentity,
} from '@thanhgaming/contracts';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Globe,
  History,
  Loader2,
  LogOut,
  Save,
  Sparkles,
  Trophy,
  UserCheck,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import {
  ApiClientError,
  fetchMe,
  fetchMyPlayHistory,
  registerHostAccount,
  revokeCurrentSession,
  updateMyProfile,
} from '@/lib/api-client';
import {
  checkGoogleOAuthEnabled,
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

async function fetchCurrentIdentityBundle(signal?: AbortSignal): Promise<{
  readonly me: PlayerIdentity | null;
  readonly email: string | null;
  readonly history: readonly PlayHistoryItem[];
}> {
  const [me, email] = await Promise.all([fetchMe(signal), getAccountUserEmail()]);
  const history = me && !me.isGuest ? await fetchMyPlayHistory(signal) : [];
  return { me, email, history };
}

export function AuthPanel({ isSupabaseConfigured }: AuthPanelProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawNext = searchParams.get('next');
  const nextPath =
    rawNext && rawNext.startsWith('/') && !rawNext.startsWith('//') && !rawNext.startsWith('/\\')
      ? rawNext
      : '/rooms/new';

  const [identity, setIdentity] = useState<PlayerIdentity | null>(null);
  const [accountEmail, setAccountEmail] = useState<string | null>(null);
  const [playHistory, setPlayHistory] = useState<readonly PlayHistoryItem[]>([]);
  const [isLoadingIdentity, setIsLoadingIdentity] = useState(true);

  const [authTab, setAuthTab] = useState<'signin' | 'signup'>('signup');
  const [googleEnabled, setGoogleEnabled] = useState(false);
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

  const refreshIdentity = async (signal?: AbortSignal) => {
    const bundle = await fetchCurrentIdentityBundle(signal);
    setIdentity(bundle.me);
    setAccountEmail(bundle.email);
    setPlayHistory(bundle.history);
    if (bundle.me) {
      setProfileName(bundle.me.displayName);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    void fetchCurrentIdentityBundle(controller.signal)
      .then((bundle) => {
        setIdentity(bundle.me);
        setAccountEmail(bundle.email);
        setPlayHistory(bundle.history);
        if (bundle.me) {
          setProfileName(bundle.me.displayName);
        }
        if (bundle.me && !bundle.me.isGuest) {
          // Signed-in account doesn't need Google OAuth probe
        } else {
          void checkGoogleOAuthEnabled().then((enabled) => {
            setGoogleEnabled(enabled);
          });
        }
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        setFeedback({
          kind: 'error',
          message: 'Chưa thể tải hồ sơ lúc này, vui lòng thử lại.',
        });
      })
      .finally(() => {
        setIsLoadingIdentity(false);
      });

    let authChangeController: AbortController | null = null;
    const unsubscribe = subscribeAuthChanges(() => {
      authChangeController?.abort();
      authChangeController = new AbortController();
      void fetchCurrentIdentityBundle(authChangeController.signal)
        .then((bundle) => {
          setIdentity(bundle.me);
          setAccountEmail(bundle.email);
          setPlayHistory(bundle.history);
          if (bundle.me) {
            setProfileName(bundle.me.displayName);
          }
        })
        .catch(() => undefined);
    });

    return () => {
      controller.abort();
      authChangeController?.abort();
      unsubscribe();
    };
  }, []);

  const handleAuthSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback(null);
    setIsSubmittingAuth(true);

    try {
      const trimmedEmail = email.trim();
      if (authTab === 'signin') {
        await signInWithPassword(trimmedEmail, password);
        await refreshIdentity();
        setFeedback({ kind: 'success', message: 'Chào mừng bạn quay trở lại!' });
        if (rawNext && rawNext.startsWith('/')) {
          router.push(nextPath);
        }
      } else {
        const parsedName = DisplayNameSchema.safeParse(signupDisplayName);
        if (!parsedName.success) {
          setFeedback({
            kind: 'error',
            message: parsedName.error.issues[0]?.message ?? 'Biệt danh chưa hợp lệ.',
          });
          return;
        }
        const reg = await registerHostAccount({
          email: trimmedEmail,
          password,
          displayName: parsedName.data,
        }).catch(async (regErr: unknown) => {
          if (regErr instanceof ApiClientError && regErr.status === 409) {
            throw regErr;
          }
          // Fallback to browser signUp if backend admin endpoint is unavailable
          const fallback = await signUpWithPassword(trimmedEmail, password, parsedName.data);
          return {
            registered: true as const,
            email: trimmedEmail,
            instantSignInReady: !fallback.requiresEmailConfirmation,
          };
        });

        if (reg.instantSignInReady) {
          await signInWithPassword(trimmedEmail, password);
          await refreshIdentity();
          setFeedback({
            kind: 'success',
            message: 'Tạo tài khoản và đăng nhập thành công! Bạn có thể mở phòng ngay bây giờ.',
          });
          if (rawNext && rawNext.startsWith('/')) {
            router.push(nextPath);
          }
        } else {
          setFeedback({
            kind: 'success',
            message:
              'Đăng ký thành công! Bạn hãy mở hộp thư email và bấm link xác nhận để hoàn tất nhé.',
          });
        }
      }
      setPassword('');
    } catch (err) {
      setFeedback({
        kind: 'error',
        message:
          err instanceof Error ? err.message : 'Đăng nhập chưa thành công, vui lòng kiểm tra lại.',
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
        message: err instanceof Error ? err.message : 'Không thể kết nối Google lúc này.',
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
        message: parsedName.error.issues[0]?.message ?? 'Biệt danh chưa hợp lệ.',
      });
      return;
    }

    setIsSavingProfile(true);
    try {
      const updated = await updateMyProfile({ displayName: parsedName.data });
      setIdentity(updated);
      setProfileName(updated.displayName);
      setFeedback({ kind: 'success', message: 'Đã đổi biệt danh thành công!' });
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof ApiClientError ? err.message : 'Không thể đổi biệt danh lúc này.',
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
      setPlayHistory([]);
      setProfileName('');
      setFeedback({ kind: 'success', message: 'Đã đăng xuất khỏi tài khoản.' });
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

      {/* Hồ sơ hiện tại */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <UserCheck className="h-5 w-5 text-indigo-400" />
            <h2 className="text-lg font-bold text-white">Hồ sơ của bạn</h2>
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
              Đăng xuất
            </button>
          )}
        </div>

        {isLoadingIdentity ? (
          <div className="mt-4 flex items-center gap-2 text-sm text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
            Đang tải hồ sơ...
          </div>
        ) : identity ? (
          <div className="mt-4 space-y-5">
            <div className="grid gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4 sm:grid-cols-2">
              <div>
                <p className="text-xs text-slate-400">Chế độ tài khoản</p>
                <p className="mt-1 text-sm font-bold text-white">
                  {identity.isGuest
                    ? 'Khách chơi nhanh (không lưu lịch sử)'
                    : 'Thành viên đã đăng nhập (lưu 10 lịch sử đấu gần nhất)'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-400">Email liên kết</p>
                <p className="mt-1 truncate text-sm font-medium text-slate-200">
                  {accountEmail ?? 'Chưa liên kết email'}
                </p>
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
                  Biệt danh hiển thị trong phòng chơi
                </label>
                <input
                  id="profile-display-name"
                  type="text"
                  maxLength={32}
                  required
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-indigo-400"
                />
              </div>

              <button
                type="submit"
                disabled={isSavingProfile || profileName.trim() === identity.displayName}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-700 disabled:opacity-50"
              >
                {isSavingProfile ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                Lưu biệt danh
              </button>
            </form>

            {!identity.isGuest && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-4">
                  <div className="flex items-center gap-2 text-sm text-indigo-200">
                    <Sparkles className="h-4 w-4 shrink-0 text-indigo-300" />
                    Tài khoản của bạn sẽ tự động lưu 10 ván đấu gần nhất!
                  </div>
                  <Link
                    href={nextPath}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold text-slate-950 transition hover:bg-emerald-400"
                  >
                    {nextPath === '/rooms/new' ? 'Mở bàn chơi ngay' : 'Tiếp tục'}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>

                {/* Bảng 10 lịch sử chơi gần nhất */}
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="inline-flex items-center gap-2 text-sm font-bold text-white">
                      <History className="h-4 w-4 text-amber-400" />
                      10 lịch sử chơi gần nhất ({playHistory.length}/10)
                    </h3>
                    <span className="text-[11px] text-slate-400">
                      Tự động xóa ván cũ hơn để gọn dữ liệu
                    </span>
                  </div>

                  {playHistory.length === 0 ? (
                    <p className="mt-3 text-xs text-slate-400">
                      Bạn chưa có ván đấu nào được lưu. Mở bàn chơi một ván là sẽ hiện ngay tại đây!
                    </p>
                  ) : (
                    <div className="mt-3 divide-y divide-slate-800/80">
                      {playHistory.map((item) => (
                        <div
                          key={item.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-white">{item.gameName}</span>
                              <span className="text-slate-400">· {item.roomName}</span>
                            </div>
                            {item.opponentSummary && (
                              <p className="mt-0.5 text-[11px] text-slate-400">
                                {item.opponentSummary}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-2.5">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-bold ${
                                item.isWin
                                  ? 'bg-amber-500/20 text-amber-300'
                                  : 'bg-slate-800 text-slate-300'
                              }`}
                            >
                              {item.isWin && <Trophy className="h-3 w-3 text-amber-400" />}
                              {item.outcomeLabel}
                            </span>
                            <span className="text-[11px] text-slate-500">
                              {new Date(item.playedAt).toLocaleDateString('vi-VN')}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : (
          <p className="mt-3 text-sm text-slate-300">
            Bạn muốn chơi ngay không cần lập tài khoản?{' '}
            <Link
              href="/rooms/new"
              className="font-semibold text-emerald-300 underline hover:text-emerald-200"
            >
              Mở phòng chơi ngay
            </Link>{' '}
            hoặc{' '}
            <Link
              href="/join"
              className="font-semibold text-indigo-300 underline hover:text-indigo-200"
            >
              Nhập mã vào phòng bạn bè
            </Link>{' '}
            luôn nhé!
          </p>
        )}
      </section>

      {/* Đăng nhập / Đăng ký Chủ phòng */}
      {(!identity || identity.isGuest) && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
            <div>
              <h2 className="text-lg font-bold text-white">Đăng nhập để lưu lịch sử chơi</h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Chỉ người đăng nhập mới lưu lại tối đa 10 ván chơi gần nhất (chơi nhanh không đăng
                nhập sẽ tự dọn sạch sau khi nghỉ).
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
                Tạo tài khoản
              </button>
            </div>
          </div>

          {!isSupabaseConfigured ? (
            <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
              Hệ thống đăng nhập đang bảo trì cấu hình, vui lòng quay lại sau ít phút.
            </div>
          ) : (
            <div className="mt-5 grid gap-6 lg:grid-cols-12">
              <form
                onSubmit={(e) => void handleAuthSubmit(e)}
                className={`space-y-4 ${googleEnabled ? 'lg:col-span-7' : 'lg:col-span-12 max-w-xl'}`}
              >
                {authTab === 'signup' && (
                  <div>
                    <label
                      htmlFor="signup-name"
                      className="block text-xs font-medium text-slate-300"
                    >
                      Biệt danh của bạn
                    </label>
                    <input
                      id="signup-name"
                      type="text"
                      required
                      maxLength={32}
                      placeholder="VD: Minh Vô Địch"
                      value={signupDisplayName}
                      onChange={(e) => setSignupDisplayName(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-indigo-400"
                    />
                  </div>
                )}

                <div>
                  <label htmlFor="auth-email" className="block text-xs font-medium text-slate-300">
                    Email
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="ban@email.com"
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
                    Mật khẩu (từ 6 ký tự)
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
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-indigo-400 disabled:opacity-50"
                >
                  {isSubmittingAuth && <Loader2 className="h-4 w-4 animate-spin" />}
                  {authTab === 'signin' ? 'Đăng nhập ngay' : 'Đăng ký tài khoản'}
                </button>
              </form>

              {googleEnabled && (
                <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-950/60 p-5 lg:col-span-5">
                  <div className="space-y-3">
                    <p className="text-xs font-semibold text-slate-300">Hoặc đăng nhập 1 chạm</p>
                    <p className="text-xs leading-relaxed text-slate-400">
                      Dùng tài khoản Google để vào nhanh không cần nhớ thêm mật khẩu.
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleGoogleLogin()}
                      disabled={isSubmittingAuth}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:border-slate-600 hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Globe className="h-4 w-4 text-indigo-300" />
                      Tiếp tục bằng Google
                    </button>
                  </div>

                  <p className="mt-4 text-[11px] leading-relaxed text-slate-500">
                    Thông tin tài khoản được bảo mật an toàn, không hiển thị email ra ngoài phòng
                    chơi.
                  </p>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
