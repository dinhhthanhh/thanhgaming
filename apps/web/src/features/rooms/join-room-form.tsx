'use client';

import { JoinRoomRequestSchema, type PlayerIdentity } from '@thanhgaming/contracts';
import { AlertCircle, ArrowRight, Eye, KeyRound, Loader2, UserCheck } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import { ApiClientError, fetchMe, joinRoom } from '@/lib/api-client';

export function JoinRoomForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const prefilledCode = (searchParams.get('code') ?? '').trim().toUpperCase();

  const [viewer, setViewer] = useState<PlayerIdentity | null>(null);
  const [isLoadingViewer, setIsLoadingViewer] = useState(true);

  const [roomCode, setRoomCode] = useState(prefilledCode);
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [asSpectator, setAsSpectator] = useState(false);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const me = await fetchMe(controller.signal);
        setViewer(me);
        if (me) {
          setDisplayName(me.displayName);
        }
      } catch {
        // Unauthenticated visitor will join as new Guest
      } finally {
        setIsLoadingViewer(false);
      }
    })();
    return () => {
      controller.abort();
    };
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    if (!viewer && displayName.trim().length === 0) {
      setErrorMessage('Vui lòng nhập Tên hiển thị để tham gia phòng với tư cách Khách (Guest).');
      return;
    }

    const parsed = JoinRoomRequestSchema.safeParse({
      roomCode,
      password,
      displayName: displayName.trim().length > 0 ? displayName : undefined,
      asSpectator,
    });

    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? 'Thông tin tham gia phòng chưa hợp lệ.');
      return;
    }

    setIsSubmitting(true);
    try {
      const joined = await joinRoom(parsed.data);
      router.push(`/rooms/${joined.room.id}`);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Không thể tham gia phòng lúc này. Vui lòng thử lại.');
      }
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {!isLoadingViewer && viewer && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-500/30 bg-indigo-500/10 p-4 text-xs text-indigo-200">
          <div className="flex items-center gap-2">
            <UserCheck className="h-4 w-4 shrink-0 text-indigo-300" />
            <span>
              Đang dùng phiên <strong>{viewer.displayName}</strong> (
              {viewer.isGuest ? 'Guest Cookie' : 'Tài khoản'})
            </span>
          </div>
          <Link href="/auth" className="font-semibold underline hover:text-white">
            Đổi phiên / Tài khoản
          </Link>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{errorMessage}</span>
        </div>
      )}

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-6"
      >
        <div>
          <label htmlFor="join-room-code" className="block text-xs font-medium text-slate-300">
            Mã phòng (6–12 ký tự chữ &amp; số) *
          </label>
          <div className="relative mt-1.5">
            <KeyRound className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-500" />
            <input
              id="join-room-code"
              type="text"
              required
              minLength={6}
              maxLength={12}
              placeholder="VD: K7M4P9"
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-10 pr-3.5 font-mono text-base tracking-widest text-white uppercase outline-none transition focus:border-indigo-400"
            />
          </div>
        </div>

        <div>
          <label htmlFor="join-display-name" className="block text-xs font-medium text-slate-300">
            Tên hiển thị trong giải đấu {!viewer ? '*' : '(có thể đổi mới)'}
          </label>
          <input
            id="join-display-name"
            type="text"
            required={!viewer}
            maxLength={32}
            placeholder="VD: Kỳ Thủ Minh"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-indigo-400"
          />
          <p className="mt-1 text-[11px] text-slate-500">
            Nếu chưa đăng nhập, máy chủ sẽ cấp tự động phiên Guest lưu trong cookie{' '}
            <code>HttpOnly</code> an toàn.
          </p>
        </div>

        <div>
          <label htmlFor="join-room-password" className="block text-xs font-medium text-slate-300">
            Mật khẩu phòng (để trống nếu phòng không đặt mật khẩu)
          </label>
          <input
            id="join-room-password"
            type="password"
            maxLength={128}
            autoComplete="off"
            placeholder="Nhập mật khẩu nếu Host yêu cầu"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-indigo-400"
          />
        </div>

        <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-sm text-slate-200">
          <input
            type="checkbox"
            checked={asSpectator}
            onChange={(e) => setAsSpectator(e.target.checked)}
            className="h-4 w-4 rounded border-slate-600 accent-indigo-500"
          />
          <Eye className="h-4 w-4 text-indigo-300" />
          <span>Vào với tư cách Khán giả (Spectator — không tính vào giới hạn người thi đấu)</span>
        </label>

        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 text-sm font-semibold text-slate-950 shadow-sm transition hover:bg-emerald-400 disabled:opacity-50"
        >
          {isSubmitting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <>
              <span>Vào sảnh phòng ngay</span>
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </form>
    </div>
  );
}
