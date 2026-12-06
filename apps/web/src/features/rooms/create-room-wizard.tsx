'use client';

import {
  CreateRoomRequestSchema,
  type GameCatalogItem,
  PLAY_MODE_CATALOG,
  type ParticipantFormat,
  PlayModeSchema,
  type PlayMode,
  type PlayerIdentity,
  ROOM_CREATION_WIZARD_STEPS,
  type RoomVisibility,
} from '@thanhgaming/contracts';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Loader2,
  LogIn,
  Sparkles,
  Swords,
  Timer,
  Trophy,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import {
  ApiClientError,
  createRoom,
  createTournamentStage,
  fetchCompatibleGames,
  fetchMe,
} from '@/lib/api-client';
import { getPlayModeDescriptor } from '@/lib/env';
import { PARTICIPANT_FORMAT_LABELS, PLAY_MODE_LABELS } from '@/lib/labels';
import { subscribeAuthChanges } from '@/lib/supabase-auth';

const MODE_ICONS: Readonly<Record<PlayMode, typeof Swords>> = {
  head_to_head: Swords,
  elimination: Timer,
  score_attack: Trophy,
};

export function CreateRoomWizard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialModeParam = PlayModeSchema.safeParse(searchParams.get('mode'));

  const [step, setStep] = useState<1 | 2 | 3 | 4>(initialModeParam.success ? 2 : 1);
  const [selectedPlayMode, setSelectedPlayMode] = useState<PlayMode | null>(
    initialModeParam.success ? initialModeParam.data : null,
  );

  const [viewer, setViewer] = useState<PlayerIdentity | null>(null);
  const [isLoadingViewer, setIsLoadingViewer] = useState(true);

  const [catalogGames, setCatalogGames] = useState<readonly GameCatalogItem[]>([]);
  const [isLoadingGames, setIsLoadingGames] = useState(initialModeParam.success);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [selectedGameVersionIds, setSelectedGameVersionIds] = useState<readonly string[]>([]);

  const [selectedFormat, setSelectedFormat] = useState<ParticipantFormat>(() =>
    initialModeParam.success
      ? (getPlayModeDescriptor(initialModeParam.data).typicalFormats[0] ?? 'solo')
      : 'one_vs_one',
  );

  const [roomName, setRoomName] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<RoomVisibility>('private');
  const [password, setPassword] = useState('');
  const [maxPlayers, setMaxPlayers] = useState(32);
  const [allowGuests, setAllowGuests] = useState(true);
  const [allowSpectators, setAllowSpectators] = useState(true);

  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const syncViewer = async () => {
      try {
        const me = await fetchMe(controller.signal);
        setViewer(me);
      } catch {
        // Ignore until submit
      } finally {
        setIsLoadingViewer(false);
      }
    };
    void syncViewer();
    const unsubscribe = subscribeAuthChanges(() => {
      void syncViewer();
    });
    return () => {
      controller.abort();
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!selectedPlayMode) {
      return;
    }

    const controller = new AbortController();
    void (async () => {
      try {
        const result = await fetchCompatibleGames(selectedPlayMode, undefined, controller.signal);
        setCatalogGames(result.items);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        setCatalogError(
          err instanceof Error ? err.message : 'Chưa tải được danh sách trò chơi lúc này.',
        );
      } finally {
        setIsLoadingGames(false);
      }
    })();

    return () => {
      controller.abort();
    };
  }, [selectedPlayMode]);

  const toggleGameSelection = (gameVersionId: string) => {
    setSelectedGameVersionIds((prev) =>
      prev.includes(gameVersionId)
        ? prev.filter((id) => id !== gameVersionId)
        : [...prev, gameVersionId],
    );
  };

  const handleSelectModeAndAdvance = (mode: PlayMode) => {
    const descriptor = getPlayModeDescriptor(mode);
    setSelectedFormat(descriptor.typicalFormats[0] ?? 'solo');
    setSelectedGameVersionIds([]);
    if (mode !== selectedPlayMode) {
      setIsLoadingGames(true);
      setCatalogError(null);
    }
    setSelectedPlayMode(mode);
    setSubmitError(null);
    setStep(2);
  };

  const handleCreateSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);

    if (!selectedPlayMode) {
      setSubmitError('Bạn hãy chọn kiểu thi đấu ở Bước 1 trước nhé.');
      setStep(1);
      return;
    }

    const parsed = CreateRoomRequestSchema.safeParse({
      playMode: selectedPlayMode,
      name: roomName,
      description,
      visibility,
      password,
      maxPlayers,
      allowGuests,
      allowSpectators,
    });

    if (!parsed.success) {
      setSubmitError(parsed.error.issues[0]?.message ?? 'Thông tin phòng chưa hợp lệ.');
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await createRoom(parsed.data);
      if (created.tournamentId && selectedGameVersionIds.length > 0) {
        let idx = 1;
        for (const gvId of selectedGameVersionIds) {
          const gameMeta = catalogGames.find((g) => g.gameVersionId === gvId);
          if (!gameMeta) continue;
          await createTournamentStage(created.tournamentId, {
            name: `Vòng ${idx} — ${gameMeta.name}`,
            gameVersionId: gvId,
            participantFormat: gameMeta.supportedFormats[0] ?? selectedFormat,
            durationSeconds: selectedPlayMode === 'head_to_head' ? 300 : 180,
            maxAttempts: selectedPlayMode === 'score_attack' ? 3 : 1,
            gameConfig: {},
          }).catch(() => undefined);
          idx += 1;
        }
      }
      router.push(`/rooms/${created.id}`);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setSubmitError(err.message);
      } else {
        setSubmitError('Chưa thể mở phòng lúc này, bạn thử lại nhé.');
      }
      setIsSubmitting(false);
    }
  };

  const modeDescriptor = selectedPlayMode ? getPlayModeDescriptor(selectedPlayMode) : null;
  const requiresHostLogin = !isLoadingViewer && (!viewer || viewer.isGuest);

  return (
    <div className="space-y-6">
      {requiresHostLogin && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4">
          <div className="flex items-start gap-2.5 text-sm text-amber-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              <p className="font-bold">Đăng nhập để làm Chủ phòng</p>
              <p className="mt-0.5 text-xs text-amber-200/85">
                Chỉ cần Chủ phòng đăng nhập để mở giải. Bạn bè được mời vào chơi không cần tạo tài
                khoản!
              </p>
            </div>
          </div>
          <Link
            href={`/auth?next=${encodeURIComponent(
              selectedPlayMode ? `/rooms/new?mode=${selectedPlayMode}` : '/rooms/new',
            )}`}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-400"
          >
            <LogIn className="h-3.5 w-3.5" />
            Đăng nhập ngay
          </Link>
        </div>
      )}

      {/* Thanh bước */}
      <ol className="grid gap-2.5 sm:grid-cols-4">
        {ROOM_CREATION_WIZARD_STEPS.map((item) => {
          const isActive = step === item.stepNumber;
          const isCompleted = step > item.stepNumber;
          const canJump =
            item.stepNumber === 1 || (selectedPlayMode !== null && item.stepNumber <= step);
          return (
            <li key={item.key}>
              <button
                type="button"
                disabled={!canJump}
                onClick={() => canJump && setStep(item.stepNumber)}
                className={`flex w-full items-center gap-2.5 rounded-xl border p-3 text-left transition ${
                  isActive
                    ? 'border-indigo-400 bg-indigo-500/15 text-white'
                    : isCompleted
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/15'
                      : 'border-slate-800 bg-slate-900/50 text-slate-400'
                } disabled:cursor-not-allowed`}
              >
                <span
                  className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
                    isActive
                      ? 'bg-indigo-500 text-white'
                      : isCompleted
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {isCompleted ? <CheckCircle2 className="h-3.5 w-3.5" /> : item.stepNumber}
                </span>
                <span className="truncate text-xs font-semibold">{item.titleVi}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {submitError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{submitError}</span>
        </div>
      )}

      {/* Bước 1 */}
      {step === 1 && (
        <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
          <div>
            <h2 className="text-lg font-bold text-white">Bước 1: Chọn kiểu thi đấu cho phòng</h2>
            <p className="mt-1 text-xs text-slate-400">
              Chọn một kiểu chơi phù hợp với nhóm bạn. Các vòng đấu trong phòng sẽ đi theo kiểu này.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            {PLAY_MODE_CATALOG.map((mode) => {
              const Icon = MODE_ICONS[mode.playMode];
              const isSelected = selectedPlayMode === mode.playMode;
              return (
                <button
                  key={mode.playMode}
                  type="button"
                  onClick={() => handleSelectModeAndAdvance(mode.playMode)}
                  className={`flex flex-col justify-between rounded-2xl border p-5 text-left transition ${
                    isSelected
                      ? 'border-indigo-400 bg-indigo-500/15'
                      : 'border-slate-800 bg-slate-950/60 hover:border-indigo-400/60 hover:bg-slate-900'
                  }`}
                >
                  <div className="space-y-3">
                    <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-300">
                      <Icon className="h-5 w-5" />
                    </span>
                    <h3 className="text-base font-bold text-white">{mode.labelVi}</h3>
                    <p className="text-xs leading-relaxed text-slate-300">{mode.summaryVi}</p>
                  </div>

                  <div className="mt-5 flex items-center justify-between border-t border-slate-800 pt-3 text-xs font-semibold text-indigo-300">
                    <span>Chọn kiểu này</span>
                    <ArrowRight className="h-4 w-4" />
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Bước 2 */}
      {step === 2 && modeDescriptor && (
        <section className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-white">
                Bước 2: Trò chơi cho kiểu {modeDescriptor.labelVi}
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Chọn trước các trò chơi yêu thích (bạn vẫn có thể thêm/đổi vòng chơi ngay trong sảnh
                phòng).
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Đổi kiểu thi đấu
            </button>
          </div>

          {isLoadingGames ? (
            <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-5 text-sm text-slate-300">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
              Đang tải danh sách trò chơi...
            </div>
          ) : catalogError ? (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200">
              {catalogError}
            </div>
          ) : catalogGames.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {catalogGames.map((game) => {
                const checked = selectedGameVersionIds.includes(game.gameVersionId);
                return (
                  <button
                    key={game.gameVersionId}
                    type="button"
                    onClick={() => toggleGameSelection(game.gameVersionId)}
                    className={`flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition ${
                      checked
                        ? 'border-indigo-400 bg-indigo-500/15'
                        : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between">
                      <span className="font-bold text-white">{game.name}</span>
                      {checked && (
                        <span className="rounded-full bg-indigo-500/20 px-2 py-0.5 text-[11px] font-semibold text-indigo-200">
                          Đã chọn
                        </span>
                      )}
                    </div>
                    {game.description && (
                      <p className="text-xs leading-relaxed text-slate-300">{game.description}</p>
                    )}
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {game.supportedFormats.map((fmt) => (
                        <span
                          key={fmt}
                          className="rounded-md bg-slate-900 px-2 py-0.5 text-[11px] text-indigo-300"
                        >
                          {PARTICIPANT_FORMAT_LABELS[fmt]}
                        </span>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-5">
              <p className="text-sm font-semibold text-slate-200">
                Các trò chơi nổi bật cho kiểu {modeDescriptor.labelVi}:{' '}
                {modeDescriptor.roadmapGames.map((g) => g.displayName).join(', ')}.
              </p>
              <p className="text-xs leading-relaxed text-slate-400">
                Bạn có thể bấm tiếp tục để mở sảnh chờ và mời bạn bè vào phòng ngay!
              </p>
            </div>
          )}

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={() => setStep(3)}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-indigo-400"
            >
              Tiếp theo
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>
      )}

      {/* Bước 3 */}
      {step === 3 && modeDescriptor && (
        <section className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-white">Bước 3: Chọn thể thức thi đấu</h2>
              <p className="mt-1 text-xs text-slate-400">
                Chọn đấu cá nhân hay đấu theo cặp/đội tùy theo trò chơi.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Quay lại
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            {modeDescriptor.typicalFormats.map((fmt) => {
              const isSelected = selectedFormat === fmt;
              return (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setSelectedFormat(fmt)}
                  className={`rounded-xl border p-4 text-left transition ${
                    isSelected
                      ? 'border-indigo-400 bg-indigo-500/15 text-white'
                      : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <p className="text-sm font-bold">{PARTICIPANT_FORMAT_LABELS[fmt]}</p>
                </button>
              );
            })}
          </div>

          <div className="flex items-start gap-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <div>
              <p className="text-xs font-bold text-white">Cách phân định kết quả</p>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-300">
                {modeDescriptor.resultModelVi}
              </p>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={() => setStep(4)}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-indigo-400"
            >
              Tiếp tục đặt tên phòng
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>
      )}

      {/* Bước 4 */}
      {step === 4 && selectedPlayMode && (
        <form
          onSubmit={(e) => void handleCreateSubmit(e)}
          className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-white">Bước 4: Đặt tên &amp; mở phòng chơi</h2>
              <p className="mt-1 text-xs text-slate-400">
                Kiểu đấu đã chọn:{' '}
                <strong className="text-indigo-300">{PLAY_MODE_LABELS[selectedPlayMode]}</strong> ·{' '}
                <span>{PARTICIPANT_FORMAT_LABELS[selectedFormat]}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep(3)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Quay lại
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="room-name" className="block text-xs font-medium text-slate-300">
                Tên giải đấu / phòng chơi *
              </label>
              <input
                id="room-name"
                type="text"
                required
                maxLength={120}
                placeholder="VD: Giải Vô Địch Cờ Caro Cuối Tuần"
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-indigo-400"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="room-description"
                className="block text-xs font-medium text-slate-300"
              >
                Lời nhắn cho người chơi (tùy chọn)
              </label>
              <textarea
                id="room-description"
                rows={2}
                maxLength={2000}
                placeholder="VD: Đúng 20h30 bấm bắt đầu nhé anh em!"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white outline-none transition focus:border-indigo-400"
              />
            </div>

            <div>
              <label htmlFor="room-visibility" className="block text-xs font-medium text-slate-300">
                Quyền xem sảnh phòng
              </label>
              <select
                id="room-visibility"
                value={visibility}
                onChange={(e) => {
                  const val = e.target.value;
                  setVisibility(val === 'public' || val === 'unlisted' ? val : 'private');
                }}
                className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-indigo-400"
              >
                <option value="private">Phòng kín (chỉ ai đã vào mới thấy danh sách)</option>
                <option value="unlisted">Vào bằng mã phòng</option>
                <option value="public">Công khai (ai có link đều xem được)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="room-max-players"
                className="block text-xs font-medium text-slate-300"
              >
                Số người chơi tối đa
              </label>
              <input
                id="room-max-players"
                type="number"
                min={2}
                max={1000}
                required
                value={maxPlayers}
                onChange={(e) => setMaxPlayers(Number(e.target.value))}
                className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-indigo-400"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="room-password" className="block text-xs font-medium text-slate-300">
                Mật khẩu phòng (bỏ trống nếu không muốn khóa)
              </label>
              <input
                id="room-password"
                type="password"
                minLength={4}
                maxLength={128}
                autoComplete="new-password"
                placeholder="Tối thiểu 4 ký tự nếu muốn đặt mật khẩu"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-indigo-400"
              />
            </div>

            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-sm text-slate-200">
              <input
                type="checkbox"
                checked={allowGuests}
                onChange={(e) => setAllowGuests(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 accent-indigo-500"
              />
              <span>Cho phép bạn bè vào chơi nhanh không cần đăng ký</span>
            </label>

            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-sm text-slate-200">
              <input
                type="checkbox"
                checked={allowSpectators}
                onChange={(e) => setAllowSpectators(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 accent-indigo-500"
              />
              <span>Cho phép Khán giả vào xem cổ vũ</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-800 pt-4">
            <button
              type="submit"
              disabled={isSubmitting || requiresHostLogin}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-6 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Mở phòng ngay
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
