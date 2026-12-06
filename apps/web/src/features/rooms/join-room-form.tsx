'use client';

import { JoinRoomRequestSchema, type PlayerIdentity } from '@thanhgaming/contracts';
import { AlertCircle, ArrowRight, Eye, Gamepad2, KeyRound, Loader2, UserCheck } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import { ApiClientError, fetchMe, joinRoom } from '@/lib/api-client';

export function JoinRoomForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const prefilledCode = (searchParams.get('code') ?? '').trim().toUpperCase();
  const prefilledWatch = searchParams.get('watch') === '1';

  const [viewer, setViewer] = useState<PlayerIdentity | null>(null);
  const [isLoadingViewer, setIsLoadingViewer] = useState(true);

  const [roomCode, setRoomCode] = useState(prefilledCode);
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [asSpectator, setAsSpectator] = useState(prefilledWatch);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void fetchMe(controller.signal)
      .then((me) => {
        setViewer(me);
        if (me) {
          setDisplayName(me.displayName);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        setIsLoadingViewer(false);
      });
    return () => {
      controller.abort();
    };
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    if (!viewer && displayName.trim().length === 0) {
      setErrorMessage('Bạn hãy đặt biệt danh trước khi vào phòng nhé.');
      return;
    }

    const parsed = JoinRoomRequestSchema.safeParse({
      roomCode,
      password,
      displayName: displayName.trim().length > 0 ? displayName : undefined,
      asSpectator,
    });

    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? 'Thông tin vào phòng chưa đúng.');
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
        setErrorMessage('Chưa vào được phòng lúc này, bạn thử lại nhé.');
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
              Đang dùng biệt danh <strong>{viewer.displayName}</strong>
            </span>
          </div>
          <Link href="/auth" className="font-semibold underline hover:text-white">
            Đổi tài khoản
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
        {/* Chọn chế độ: Vào thi đấu vs Vào xem trực tiếp */}
        <div>
          <span className="block text-xs font-medium text-slate-300">Bạn muốn vào phòng để:</span>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setAsSpectator(false)}
              className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                !asSpectator
                  ? 'border-emerald-400 bg-emerald-500/15 text-white'
                  : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700'
              }`}
            >
              <Gamepad2
                className={`mt-0.5 h-5 w-5 shrink-0 ${
                  !asSpectator ? 'text-emerald-400' : 'text-slate-400'
                }`}
              />
              <div>
                <p className="text-sm font-extrabold">Vào thi đấu</p>
                <p className="mt-0.5 text-xs text-slate-300">
                  Trực tiếp tham gia đánh cờ / đua điểm trong phòng.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setAsSpectator(true)}
              className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                asSpectator
                  ? 'border-indigo-400 bg-indigo-500/15 text-white'
                  : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700'
              }`}
            >
              <Eye
                className={`mt-0.5 h-5 w-5 shrink-0 ${
                  asSpectator ? 'text-indigo-300' : 'text-slate-400'
                }`}
              />
              <div>
                <p className="text-sm font-extrabold">Vào xem cổ vũ (Khán giả)</p>
                <p className="mt-0.5 text-xs text-slate-300">
                  Xem trực tiếp từng nước đi kể cả khi phòng đã đủ người hoặc đang đấu.
                </p>
              </div>
            </button>
          </div>
        </div>

        <div>
          <label htmlFor="join-room-code" className="block text-xs font-medium text-slate-300">
            Mã phòng *
          </label>
          <div className="relative mt-1.5">
            <KeyRound className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-500" />
            <input
              id="join-room-code"
              type="text"
              required
              minLength={6}
              maxLength={12}
              placeholder="Nhập mã phòng (VD: K7M4P9X2)"
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-10 pr-3.5 font-mono text-base tracking-widest text-white uppercase outline-none transition focus:border-indigo-400"
            />
          </div>
        </div>

        <div>
          <label htmlFor="join-display-name" className="block text-xs font-medium text-slate-300">
            Biệt danh của bạn {!viewer ? '*' : ''}
          </label>
          <input
            id="join-display-name"
            type="text"
            required={!viewer}
            maxLength={32}
            placeholder={asSpectator ? 'VD: Tuấn Khán Giả' : 'VD: Minh Tia Chớp'}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-indigo-400"
          />
        </div>

        <div>
          <label htmlFor="join-room-password" className="block text-xs font-medium text-slate-300">
            Mật khẩu phòng (bỏ trống nếu phòng không khóa)
          </label>
          <input
            id="join-room-password"
            type="password"
            maxLength={128}
            autoComplete="off"
            placeholder="Chỉ nhập khi Chủ phòng có đặt mật khẩu"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-indigo-400"
          />
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-extrabold shadow-sm transition disabled:opacity-50 ${
            asSpectator
              ? 'bg-indigo-500 text-white hover:bg-indigo-400'
              : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
          }`}
        >
          {isSubmitting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <>
              {asSpectator ? <Eye className="h-4 w-4" /> : <Gamepad2 className="h-4 w-4" />}
              <span>{asSpectator ? 'Vào xem trực tiếp ngay' : 'Vào phòng thi đấu'}</span>
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </form>
    </div>
  );
}
