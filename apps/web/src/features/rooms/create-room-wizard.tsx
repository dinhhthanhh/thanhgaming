'use client';

import {
  CreateRoomRequestSchema,
  type GameCatalogItem,
  PLAY_MODE_CATALOG,
  type ParticipantFormat,
  PlayModeSchema,
  type PlayMode,
  type PlayerIdentity,
  type RoomVisibility,
} from '@thanhgaming/contracts';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  History,
  Loader2,
  Sparkles,
  Swords,
  Timer,
  Trophy,
  UserCheck,
  Users,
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

const GROUP_PRESETS = [4, 8, 16, 32, 64] as const;

function describeGameSeatRule(game: GameCatalogItem): string {
  if (game.minPlayers === 2 && game.maxPlayers === 2) {
    return 'Bàn đúng 2 người chơi (người vào sau ngồi xem chờ hết ván vào chơi)';
  }
  if (game.minPlayers < game.maxPlayers && game.maxPlayers <= 6) {
    return `Bàn từ ${game.minPlayers} đến ${game.maxPlayers} người (3 người cũng chơi được, đủ ${game.maxPlayers} ghế thì dừng)`;
  }
  return `Tối đa ${game.maxPlayers} người chơi`;
}

export function CreateRoomWizard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialModeParam = PlayModeSchema.safeParse(searchParams.get('mode'));

  const [step, setStep] = useState<1 | 2 | 3>(initialModeParam.success ? 2 : 1);
  const [selectedPlayMode, setSelectedPlayMode] = useState<PlayMode | null>(
    initialModeParam.success ? initialModeParam.data : null,
  );

  const [viewer, setViewer] = useState<PlayerIdentity | null>(null);
  const [hostNickname, setHostNickname] = useState('');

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
  const [visibility, setVisibility] = useState<RoomVisibility>('public');
  const [password, setPassword] = useState('');
  const [groupMaxPlayers, setGroupMaxPlayers] = useState<number>(16);
  const [allowSpectators, setAllowSpectators] = useState(true);

  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const syncViewer = async () => {
      try {
        const me = await fetchMe(controller.signal);
        setViewer(me);
        if (me) {
          setHostNickname((prev) => prev || me.displayName);
        }
      } catch {
        // Guest without session yet — completely fine!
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
        // Sort Cờ Caro first for head_to_head
        const ordered = [...result.items].sort((a, b) => a.gameKey.localeCompare(b.gameKey));
        setCatalogGames(ordered);
        if (ordered.length > 0) {
          setSelectedGameVersionIds((prev) =>
            prev.length > 0 ? prev : [ordered[0]!.gameVersionId],
          );
          const firstFmt = ordered[0]?.supportedFormats[0];
          if (firstFmt) {
            setSelectedFormat(firstFmt);
          }
        }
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

  const handlePickGame = (game: GameCatalogItem) => {
    if (selectedPlayMode === 'head_to_head') {
      // Đối kháng: mỗi bàn cố định đúng 1 trò chơi theo chuẩn số ghế của trò đó
      setSelectedGameVersionIds([game.gameVersionId]);
      if (game.supportedFormats[0]) {
        setSelectedFormat(game.supportedFormats[0]);
      }
      return;
    }

    setSelectedGameVersionIds((prev) =>
      prev.includes(game.gameVersionId)
        ? prev.filter((id) => id !== game.gameVersionId)
        : [...prev, game.gameVersionId],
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

  const selectedGames = catalogGames.filter((g) =>
    selectedGameVersionIds.includes(g.gameVersionId),
  );
  const primaryHeadToHeadGame =
    selectedPlayMode === 'head_to_head' ? (selectedGames[0] ?? catalogGames[0] ?? null) : null;

  // Head-to-head locks maxPlayers strictly to that game's table limit (Caro = 2, Cá Ngựa = 4)
  const resolvedMaxPlayers =
    selectedPlayMode === 'head_to_head'
      ? (primaryHeadToHeadGame?.maxPlayers ?? 2)
      : groupMaxPlayers;

  const handleCreateSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);

    if (!selectedPlayMode) {
      setSubmitError('Bạn hãy chọn kiểu chơi ở Bước 1 trước nhé.');
      setStep(1);
      return;
    }

    const fallbackRoomTitle = primaryHeadToHeadGame
      ? `Bàn ${primaryHeadToHeadGame.name}`
      : selectedGames[0]
        ? `Phòng ${selectedGames[0].name}`
        : 'Phòng Chơi Nhanh';

    const finalRoomName = roomName.trim() || fallbackRoomTitle;

    const parsed = CreateRoomRequestSchema.safeParse({
      playMode: selectedPlayMode,
      name: finalRoomName,
      hostDisplayName: hostNickname.trim() || undefined,
      description,
      visibility,
      password,
      maxPlayers: resolvedMaxPlayers,
      allowGuests: true,
      allowSpectators: selectedPlayMode === 'head_to_head' ? true : allowSpectators,
    });

    if (!parsed.success) {
      setSubmitError(parsed.error.issues[0]?.message ?? 'Thông tin phòng chưa hợp lệ.');
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await createRoom(parsed.data);
      const gamesToSetup =
        selectedGames.length > 0 ? selectedGames : catalogGames[0] ? [catalogGames[0]] : [];

      if (created.tournamentId && gamesToSetup.length > 0) {
        let idx = 1;
        for (const gameMeta of gamesToSetup) {
          await createTournamentStage(created.tournamentId, {
            name:
              selectedPlayMode === 'head_to_head'
                ? `Bàn ${gameMeta.name}`
                : `Vòng ${idx} — ${gameMeta.name}`,
            gameVersionId: gameMeta.gameVersionId,
            participantFormat: gameMeta.supportedFormats[0] ?? selectedFormat,
            durationSeconds: selectedPlayMode === 'head_to_head' ? 900 : 180,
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

  const stepItems = [
    { stepNo: 1 as const, label: 'Chọn kiểu chơi' },
    { stepNo: 2 as const, label: 'Chọn trò chơi' },
    { stepNo: 3 as const, label: 'Mở bàn chơi ngay' },
  ];

  return (
    <div className="space-y-6">
      {/* Thanh trạng thái chơi nhanh vs lưu lịch sử */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 px-4 py-3 text-xs">
        {viewer && !viewer.isGuest ? (
          <div className="flex items-center gap-2 text-emerald-200">
            <UserCheck className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>
              Đang đăng nhập: <strong>{viewer.displayName}</strong> — Tự động lưu 10 ván gần nhất!
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-slate-300">
            <Sparkles className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>
              <strong>Chơi ngay không cần lập tài khoản!</strong> Ai mở phòng người đó làm Chủ phòng
              (chỉ lưu lịch sử khi đăng nhập).
            </span>
          </div>
        )}

        {(!viewer || viewer.isGuest) && (
          <Link
            href="/auth?next=/rooms/new"
            className="inline-flex items-center gap-1 font-semibold text-indigo-300 hover:text-white"
          >
            <History className="h-3.5 w-3.5" />
            Đăng nhập nếu muốn lưu lịch sử
          </Link>
        )}
      </div>

      {/* Thanh 3 bước gọn nhẹ */}
      <ol className="grid gap-2.5 sm:grid-cols-3">
        {stepItems.map((item) => {
          const isActive = step === item.stepNo;
          const isCompleted = step > item.stepNo;
          const canJump = item.stepNo === 1 || (selectedPlayMode !== null && item.stepNo <= step);
          return (
            <li key={item.stepNo}>
              <button
                type="button"
                disabled={!canJump}
                onClick={() => canJump && setStep(item.stepNo)}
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
                  {isCompleted ? <CheckCircle2 className="h-3.5 w-3.5" /> : item.stepNo}
                </span>
                <span className="truncate text-xs font-semibold">{item.label}</span>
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
            <h2 className="text-lg font-bold text-white">Bước 1: Bạn muốn chơi kiểu nào?</h2>
            <p className="mt-1 text-xs text-slate-400">
              Chọn một kiểu chơi để mở bàn cùng bạn bè ngay.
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
                Bước 2: Chọn trò chơi ({modeDescriptor.labelVi})
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                {selectedPlayMode === 'head_to_head'
                  ? 'Chọn trò đối kháng bạn muốn mở bàn — số ghế chơi sẽ tự đặt chuẩn theo trò đó!'
                  : 'Chọn một hoặc nhiều trò chơi cho các vòng thử thách.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Đổi kiểu chơi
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
                    onClick={() => handlePickGame(game)}
                    className={`flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition ${
                      checked
                        ? 'border-emerald-400 bg-emerald-500/15'
                        : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="text-base font-extrabold text-white">{game.name}</span>
                      {checked && (
                        <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                          Đang chọn ✓
                        </span>
                      )}
                    </div>
                    {game.description && (
                      <p className="text-xs leading-relaxed text-slate-300">{game.description}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="rounded-md bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-indigo-300">
                        {selectedPlayMode === 'head_to_head'
                          ? describeGameSeatRule(game)
                          : PARTICIPANT_FORMAT_LABELS[game.supportedFormats[0] ?? 'solo']}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-5 text-sm text-slate-300">
              Chưa có trò chơi nào cho kiểu này.
            </div>
          )}

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={() => setStep(3)}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-extrabold text-slate-950 transition hover:bg-emerald-400"
            >
              Tiếp tục mở bàn
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>
      )}

      {/* Bước 3: Mở bàn chơi ngay — KHÔNG cần đăng nhập, KHÔNG hỏi số người cho Đối kháng */}
      {step === 3 && selectedPlayMode && (
        <form
          onSubmit={(e) => void handleCreateSubmit(e)}
          className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-white">Bước 3: Mở bàn chơi ngay</h2>
              <p className="mt-1 text-xs text-slate-400">
                {primaryHeadToHeadGame ? (
                  <>
                    Trò chơi:{' '}
                    <strong className="text-emerald-300">{primaryHeadToHeadGame.name}</strong> ·{' '}
                    <span>{describeGameSeatRule(primaryHeadToHeadGame)}</span>
                  </>
                ) : (
                  <>
                    Kiểu chơi:{' '}
                    <strong className="text-indigo-300">
                      {PLAY_MODE_LABELS[selectedPlayMode]}
                    </strong>
                  </>
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Đổi trò chơi
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {/* Tên người tạo phòng (tùy chọn — bỏ trống tự lấy User + số ngẫu nhiên) */}
            {(!viewer || viewer.isGuest) && (
              <div>
                <label htmlFor="host-nickname" className="block text-xs font-medium text-slate-300">
                  Tên của bạn trong phòng (tùy chọn)
                </label>
                <input
                  id="host-nickname"
                  type="text"
                  maxLength={32}
                  placeholder="Để trống sẽ tự đặt User + số ngẫu nhiên"
                  value={hostNickname}
                  onChange={(e) => setHostNickname(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-indigo-400"
                />
              </div>
            )}

            <div className={viewer && !viewer.isGuest ? 'sm:col-span-2' : ''}>
              <label htmlFor="room-name" className="block text-xs font-medium text-slate-300">
                Tên bàn chơi / phòng chơi (bỏ trống sẽ tự đặt đẹp)
              </label>
              <input
                id="room-name"
                type="text"
                maxLength={120}
                placeholder={
                  primaryHeadToHeadGame
                    ? `VD: Bàn ${primaryHeadToHeadGame.name} Vui Vẻ`
                    : 'VD: Đua Top Cùng Hội Bạn'
                }
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-indigo-400"
              />
            </div>

            {selectedPlayMode === 'head_to_head' && primaryHeadToHeadGame ? (
              <div className="sm:col-span-2 flex items-start gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-200">
                <Users className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <div>
                  <p className="font-extrabold">
                    {primaryHeadToHeadGame.minPlayers === primaryHeadToHeadGame.maxPlayers
                      ? `${primaryHeadToHeadGame.name}: Bàn cố định đúng ${primaryHeadToHeadGame.maxPlayers} ghế chơi`
                      : `${primaryHeadToHeadGame.name}: Bàn từ ${primaryHeadToHeadGame.minPlayers} đến ${primaryHeadToHeadGame.maxPlayers} ghế chơi`}
                  </p>
                  <p className="mt-0.5 text-emerald-100/85">
                    {primaryHeadToHeadGame.minPlayers === 2 &&
                    primaryHeadToHeadGame.maxPlayers === 4
                      ? 'Có 2 người hoặc 3 người là bấm chơi luôn được, đủ 4 người thì khóa ghế. Bạn nào vào sau khi đang đánh sẽ tự động ngồi xem và vào chơi ở ván tiếp theo!'
                      : 'Đủ 2 người là bắt đầu đánh ngay. Bạn nào vào sau khi bàn đang chơi sẽ tự động ngồi xem trực tiếp, hết ván có thể đổi ghế vào chơi!'}
                  </p>
                </div>
              </div>
            ) : (
              <div>
                <label
                  htmlFor="room-max-players"
                  className="block text-xs font-medium text-slate-300"
                >
                  Số người chơi tối đa
                </label>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {GROUP_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setGroupMaxPlayers(preset)}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                        groupMaxPlayers === preset
                          ? 'border-indigo-400 bg-indigo-500 text-white'
                          : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                  <input
                    id="room-max-players"
                    type="number"
                    min={2}
                    max={1000}
                    required
                    value={groupMaxPlayers}
                    onChange={(e) => setGroupMaxPlayers(Math.max(2, Number(e.target.value) || 2))}
                    className="w-20 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white outline-none transition focus:border-indigo-400"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="room-visibility" className="block text-xs font-medium text-slate-300">
                Quyền vào phòng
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
                <option value="public">Công khai (ai có link/mã đều vào được)</option>
                <option value="unlisted">Vào bằng mã phòng</option>
                <option value="private">Phòng kín</option>
              </select>
            </div>

            <div>
              <label htmlFor="room-password" className="block text-xs font-medium text-slate-300">
                Mật khẩu bàn (bỏ trống nếu không khóa)
              </label>
              <input
                id="room-password"
                type="password"
                minLength={4}
                maxLength={128}
                autoComplete="new-password"
                placeholder="Để trống cho bạn bè vào nhanh"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-indigo-400"
              />
            </div>

            {selectedPlayMode !== 'head_to_head' && (
              <label className="sm:col-span-2 flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-sm text-slate-200">
                <input
                  type="checkbox"
                  checked={allowSpectators}
                  onChange={(e) => setAllowSpectators(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-600 accent-indigo-500"
                />
                <Eye className="h-4 w-4 shrink-0 text-indigo-300" />
                <span>Cho phép người ngoài vào xem bảng xếp hạng trực tiếp</span>
              </label>
            )}

            <div className="sm:col-span-2">
              <label
                htmlFor="room-description"
                className="block text-xs font-medium text-slate-300"
              >
                Lời nhắn ngắn (tùy chọn)
              </label>
              <input
                id="room-description"
                type="text"
                maxLength={200}
                placeholder="VD: Ai thua khao nước nhé!"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white outline-none transition focus:border-indigo-400"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-4">
            <p className="text-xs text-slate-400">
              Bấm nút bên phải là có ngay Mã phòng &amp; Link gửi bạn bè vào chiến luôn!
            </p>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-6 py-3 text-sm font-extrabold text-slate-950 shadow-sm transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Mở phòng ngay!
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
