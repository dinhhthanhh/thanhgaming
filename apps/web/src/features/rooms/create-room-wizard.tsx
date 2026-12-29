'use client';

import {
  CreateRoomRequestSchema,
  type GameCatalogItem,
  type GameConfigFieldDescriptor,
  type InitialRoomStageInput,
  PlayModeSchema,
  ROOM_EXPERIENCE_CATEGORIES,
  RoomExperienceCategorySchema,
  type RoomExperienceCategory,
  type PlayerIdentity,
  type RoomSummary,
  type RoomVisibility,
  getExperienceDescriptor,
} from '@thanhgaming/contracts';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Dices,
  Eye,
  History,
  Loader2,
  Settings2,
  Sparkles,
  Swords,
  Timer,
  Trash2,
  Trophy,
  UserCheck,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import {
  ApiClientError,
  closeRoom,
  createRoom,
  fetchCompatibleGames,
  fetchMe,
  fetchMyActiveRoom,
} from '@/lib/api-client';
import { subscribeAuthChanges } from '@/lib/supabase-auth';

const CATEGORY_ICONS: Readonly<Record<RoomExperienceCategory, typeof Swords>> = {
  duel_1v1: Swords,
  party_ffa: Dices,
  elimination: Timer,
  score_attack: Trophy,
};

const TURN_TIME_OPTIONS = [15, 25, 35, 60] as const;

function resolveInitialCategory(
  rawCat: string | null,
  rawMode: string | null,
  rawGame: string | null,
): RoomExperienceCategory | null {
  const catParsed = RoomExperienceCategorySchema.safeParse(rawCat);
  if (catParsed.success) return catParsed.data;

  if (
    rawGame === 'co-ca-ngua' ||
    rawGame === 'uno' ||
    rawGame === 'exploding-kittens' ||
    rawGame === 'draw-and-guess'
  ) {
    return 'party_ffa';
  }
  if (rawGame === 'caro') return 'duel_1v1';

  const modeParsed = PlayModeSchema.safeParse(rawMode);
  if (!modeParsed.success) return null;
  if (modeParsed.data === 'elimination') return 'elimination';
  if (modeParsed.data === 'score_attack') return 'score_attack';
  return 'duel_1v1';
}

function matchesExperienceCategory(
  game: GameCatalogItem,
  category: RoomExperienceCategory,
): boolean {
  if (game.experienceCategory) {
    return game.experienceCategory === category;
  }
  if (category === 'duel_1v1') {
    return game.supportedFormats.includes('one_vs_one');
  }
  if (category === 'party_ffa') {
    return game.supportedFormats.includes('free_for_all');
  }
  if (category === 'elimination') {
    return game.supportedPlayModes.includes('elimination');
  }
  return game.supportedPlayModes.includes('score_attack');
}

function buildDefaultConfigMap(game: GameCatalogItem): Record<string, unknown> {
  const out: Record<string, unknown> = { ...game.defaultConfig };
  for (const field of game.uiConfigFields) {
    if (out[field.key] === undefined) {
      out[field.key] = field.defaultValue;
    }
  }
  return out;
}

export function CreateRoomWizard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const preselectGameKey = searchParams.get('game')?.trim() || null;
  const initialCategory = resolveInitialCategory(
    searchParams.get('category'),
    searchParams.get('mode'),
    preselectGameKey,
  );

  const [step, setStep] = useState<1 | 2 | 3>(initialCategory ? (preselectGameKey ? 3 : 2) : 1);
  const [selectedCategory, setSelectedCategory] = useState<RoomExperienceCategory | null>(
    initialCategory,
  );

  const [viewer, setViewer] = useState<PlayerIdentity | null>(null);
  const [myActiveRoom, setMyActiveRoom] = useState<RoomSummary | null>(null);
  const [isCancellingExisting, setIsCancellingExisting] = useState(false);
  const [hostLimitConflict, setHostLimitConflict] = useState(false);
  const [hostNickname, setHostNickname] = useState('');

  const [allModeGames, setAllModeGames] = useState<readonly GameCatalogItem[]>([]);
  const [isLoadingGames, setIsLoadingGames] = useState(Boolean(initialCategory));
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [selectedGameVersionIds, setSelectedGameVersionIds] = useState<readonly string[]>([]);
  const [gameConfigsByVersion, setGameConfigsByVersion] = useState<
    Readonly<Record<string, Record<string, unknown>>>
  >({});

  // Room & rules configuration
  const [isDuelBracket, setIsDuelBracket] = useState(false);
  const [turnDurationSeconds, setTurnDurationSeconds] = useState(25);
  const [stageDurationSeconds, setStageDurationSeconds] = useState(180);
  const [scoreMaxAttempts, setScoreMaxAttempts] = useState(3);
  const [scoreAggregation, setScoreAggregation] = useState<'best' | 'sum'>('best');

  const [roomName, setRoomName] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<RoomVisibility>('public');
  const [password, setPassword] = useState('');
  const [allowSpectators, setAllowSpectators] = useState(true);

  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const experienceDescriptor = selectedCategory ? getExperienceDescriptor(selectedCategory) : null;
  const selectedPlayMode = experienceDescriptor?.playMode ?? null;

  useEffect(() => {
    const controller = new AbortController();
    const syncViewer = async () => {
      try {
        const [me, active] = await Promise.all([
          fetchMe(controller.signal),
          fetchMyActiveRoom(controller.signal),
        ]);
        setViewer(me);
        setMyActiveRoom(active);
        if (me) {
          setHostNickname((prev) => prev || me.displayName);
        }
      } catch {
        // Unauthenticated visitor — guest session will be auto-created on POST /rooms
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
    if (!selectedPlayMode || !selectedCategory) {
      return;
    }

    const controller = new AbortController();

    void (async () => {
      try {
        const result = await fetchCompatibleGames(selectedPlayMode, undefined, controller.signal);
        const ordered = [...result.items].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
        setAllModeGames(ordered);

        const filtered = ordered.filter((g) => matchesExperienceCategory(g, selectedCategory));
        setGameConfigsByVersion((prev) => {
          const next = { ...prev };
          for (const g of ordered) {
            if (!next[g.gameVersionId]) {
              next[g.gameVersionId] = buildDefaultConfigMap(g);
            }
          }
          return next;
        });

        const matchedPreselect = preselectGameKey
          ? filtered.find((g) => g.gameKey === preselectGameKey)
          : undefined;
        const defaultGame = matchedPreselect ?? filtered[0];

        if (defaultGame) {
          setSelectedGameVersionIds((prev) => {
            const validExisting = prev.filter((id) => filtered.some((g) => g.gameVersionId === id));
            if (matchedPreselect) {
              return [matchedPreselect.gameVersionId];
            }
            return validExisting.length > 0 ? validExisting : [defaultGame.gameVersionId];
          });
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
  }, [preselectGameKey, selectedCategory, selectedPlayMode]);

  const filteredGames = useMemo(
    () =>
      selectedCategory
        ? allModeGames.filter((g) => matchesExperienceCategory(g, selectedCategory))
        : [],
    [allModeGames, selectedCategory],
  );

  const selectedGames = useMemo(
    () =>
      selectedGameVersionIds
        .map((id) => filteredGames.find((g) => g.gameVersionId === id))
        .filter((g): g is GameCatalogItem => Boolean(g)),
    [filteredGames, selectedGameVersionIds],
  );

  const primarySingleGame =
    selectedCategory === 'duel_1v1' || selectedCategory === 'party_ffa'
      ? (selectedGames[0] ?? filteredGames[0] ?? null)
      : null;

  const handleSelectCategory = (category: RoomExperienceCategory) => {
    setSelectedCategory(category);
    setSelectedGameVersionIds([]);
    setIsDuelBracket(false);
    setIsLoadingGames(true);
    setCatalogError(null);
    setSubmitError(null);
    setStep(2);
  };

  const handlePickGame = (game: GameCatalogItem) => {
    if (selectedCategory === 'duel_1v1' || selectedCategory === 'party_ffa') {
      setSelectedGameVersionIds([game.gameVersionId]);
      return;
    }

    setSelectedGameVersionIds((prev) => {
      if (prev.includes(game.gameVersionId)) {
        return prev.length > 1 ? prev.filter((id) => id !== game.gameVersionId) : prev;
      }
      return [...prev, game.gameVersionId];
    });
  };

  const handleUpdateConfigField = (
    gameVersionId: string,
    field: GameConfigFieldDescriptor,
    rawVal: string | number | boolean,
  ) => {
    let coerced: string | number | boolean = rawVal;
    if (field.kind === 'number') {
      coerced = Number(rawVal);
    } else if (field.kind === 'select' && typeof field.defaultValue === 'number') {
      coerced = Number(rawVal);
    }
    setGameConfigsByVersion((prev) => ({
      ...prev,
      [gameVersionId]: {
        ...(prev[gameVersionId] ?? {}),
        [field.key]: coerced,
      },
    }));
  };

  const resolvedMaxPlayers = useMemo(() => {
    if (selectedCategory === 'duel_1v1') {
      return isDuelBracket ? 32 : 2;
    }
    if (selectedCategory === 'party_ffa' && primarySingleGame) {
      return primarySingleGame.maxPlayers;
    }
    return 100;
  }, [isDuelBracket, primarySingleGame, selectedCategory]);

  const handleCancelExistingRoom = async () => {
    if (!myActiveRoom) return;
    setSubmitError(null);
    setIsCancellingExisting(true);
    try {
      await closeRoom(myActiveRoom.id, 'Hủy phòng cũ từ trang tạo phòng');
      setMyActiveRoom(null);
      setHostLimitConflict(false);
    } catch (err) {
      setSubmitError(
        err instanceof ApiClientError ? err.message : 'Chưa thể hủy phòng cũ lúc này.',
      );
    } finally {
      setIsCancellingExisting(false);
    }
  };

  const submitCreateRoom = async (replaceExisting: boolean) => {
    setSubmitError(null);
    setHostLimitConflict(false);

    if (!selectedCategory || !selectedPlayMode || !experienceDescriptor) {
      setSubmitError('Bạn hãy chọn kiểu phòng ở Bước 1 trước nhé.');
      setStep(1);
      return;
    }

    const gamesToSetup =
      selectedGames.length > 0 ? selectedGames : filteredGames[0] ? [filteredGames[0]] : [];
    if (gamesToSetup.length === 0) {
      setSubmitError('Bạn hãy chọn ít nhất một trò chơi ở Bước 2 nhé.');
      setStep(2);
      return;
    }

    const fallbackTitle =
      selectedCategory === 'duel_1v1' && primarySingleGame
        ? isDuelBracket
          ? `Giải ${primarySingleGame.name}`
          : `Bàn ${primarySingleGame.name}`
        : selectedCategory === 'party_ffa' && primarySingleGame
          ? `Bàn ${primarySingleGame.name}`
          : `Phòng ${gamesToSetup[0]!.name}`;

    const initialStages: InitialRoomStageInput[] = gamesToSetup.map((g, idx) => ({
      name:
        selectedPlayMode === 'head_to_head'
          ? isDuelBracket
            ? `Nhánh Đấu Loại — ${g.name}`
            : `Bàn ${g.name}`
          : `Vòng ${idx + 1} — ${g.name}`,
      gameVersionId: g.gameVersionId,
      participantFormat: experienceDescriptor.defaultFormat,
      durationSeconds: selectedPlayMode === 'head_to_head' ? 900 : stageDurationSeconds,
      maxAttempts: selectedPlayMode === 'score_attack' ? scoreMaxAttempts : 1,
      gameConfig: gameConfigsByVersion[g.gameVersionId] ?? g.defaultConfig,
      ...(selectedPlayMode === 'score_attack' ? { scoreAggregation } : {}),
      advancementRule:
        selectedPlayMode === 'head_to_head'
          ? { type: 'bracket_winner' as const }
          : idx === gamesToSetup.length - 1
            ? { type: 'top_n' as const, value: 1 }
            : { type: 'top_percent' as const, value: 50 },
    }));

    const parsed = CreateRoomRequestSchema.safeParse({
      playMode: selectedPlayMode,
      name: roomName.trim() || fallbackTitle,
      hostDisplayName: hostNickname.trim() || undefined,
      description,
      visibility,
      password,
      allowGuests: true,
      allowSpectators: selectedPlayMode === 'head_to_head' ? true : allowSpectators,
      isBracket: selectedCategory === 'duel_1v1' ? isDuelBracket : false,
      turnDurationSeconds,
      replaceExisting,
      initialStages,
    });

    if (!parsed.success) {
      setSubmitError(parsed.error.issues[0]?.message ?? 'Thông tin cấu hình phòng chưa hợp lệ.');
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await createRoom(parsed.data);
      router.push(`/rooms/${created.id}`);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'ROOM_HOST_LIMIT_EXCEEDED') {
        setHostLimitConflict(true);
        void fetchMyActiveRoom().then((active) => setMyActiveRoom(active));
      }
      setSubmitError(
        err instanceof ApiClientError
          ? err.message
          : 'Chưa thể mở phòng lúc này, bạn vui lòng thử lại nhé.',
      );
      setIsSubmitting(false);
    }
  };

  const handleCreateSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await submitCreateRoom(false);
  };

  const stepItems = [
    { stepNo: 1 as const, label: 'Chọn dòng game' },
    { stepNo: 2 as const, label: 'Chọn trò chơi' },
    { stepNo: 3 as const, label: 'Chỉnh luật & Mở bàn' },
  ];

  return (
    <div className="space-y-6">
      {/* Thanh trạng thái khách vs tài khoản */}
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
              <strong>Mở bàn ngay không cần tạo tài khoản!</strong> Thiếu người có thể thêm Bot AI
              vào chơi cùng ngay trong sảnh.
            </span>
          </div>
        )}

        {(!viewer || viewer.isGuest) && (
          <Link
            href="/auth?next=/rooms/new"
            className="inline-flex items-center gap-1 font-semibold text-indigo-300 hover:text-white"
          >
            <History className="h-3.5 w-3.5" />
            Đăng nhập để lưu lịch sử
          </Link>
        )}
      </div>

      {/* Cảnh báo nếu đang làm Chủ phòng của 1 phòng khác */}
      {myActiveRoom && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/50 bg-amber-500/10 p-4 text-xs">
          <div className="space-y-0.5 text-amber-100">
            <p className="font-extrabold">
              Bạn đang làm Chủ phòng của &ldquo;{myActiveRoom.name}&rdquo; (Mã:{' '}
              <span className="font-mono">{myActiveRoom.roomCode}</span>).
            </p>
            <p className="text-amber-200/85">
              Mỗi người chỉ được mở tối đa 1 phòng cùng lúc — hãy vào lại hoặc hủy phòng cũ trước
              khi mở bàn mới.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/rooms/${myActiveRoom.id}`}
              className="rounded-xl bg-indigo-500 px-3.5 py-2 font-extrabold text-white transition hover:bg-indigo-400"
            >
              Quay lại phòng đang mở
            </Link>
            <button
              type="button"
              disabled={isCancellingExisting}
              onClick={() => void handleCancelExistingRoom()}
              className="inline-flex items-center gap-1 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 font-bold text-rose-200 transition hover:bg-rose-500/25 disabled:opacity-50"
            >
              {isCancellingExisting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" />
              )}
              Hủy phòng cũ ngay
            </button>
          </div>
        </div>
      )}

      {/* Thanh bước tiến trình */}
      <ol className="grid gap-2.5 sm:grid-cols-3">
        {stepItems.map((item) => {
          const isActive = step === item.stepNo;
          const isCompleted = step > item.stepNo;
          const canJump = item.stepNo === 1 || selectedCategory !== null;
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
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{submitError}</span>
          </div>
          {hostLimitConflict && (
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => void submitCreateRoom(true)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-extrabold text-white transition hover:bg-rose-500 disabled:opacity-50"
            >
              {isSubmitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" />
              )}
              Hủy phòng cũ &amp; mở phòng mới ngay
            </button>
          )}
        </div>
      )}

      {/* Bước 1: 4 thẻ trải nghiệm trực quan */}
      {step === 1 && (
        <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
          <div>
            <h2 className="text-lg font-bold text-white">Bước 1: Chọn dòng trò chơi bạn muốn mở</h2>
            <p className="mt-1 text-xs text-slate-400">
              Mỗi dòng game được thiết kế bàn chơi, số ghế và bộ luật riêng chuẩn xác.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {ROOM_EXPERIENCE_CATEGORIES.map((cat) => {
              const Icon = CATEGORY_ICONS[cat.category];
              const isSelected = selectedCategory === cat.category;
              return (
                <button
                  key={cat.category}
                  type="button"
                  onClick={() => handleSelectCategory(cat.category)}
                  className={`flex flex-col justify-between rounded-2xl border p-5 text-left transition ${
                    isSelected
                      ? 'border-indigo-400 bg-indigo-500/15'
                      : 'border-slate-800 bg-slate-950/60 hover:border-indigo-400/60 hover:bg-slate-900'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-300">
                        <Icon className="h-5 w-5" />
                      </span>
                      <span className="rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-bold text-indigo-200">
                        {cat.badgeVi}
                      </span>
                    </div>
                    <h3 className="text-base font-extrabold text-white">{cat.labelVi}</h3>
                    <p className="text-xs leading-relaxed text-slate-300">{cat.summaryVi}</p>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-slate-800 pt-3 text-xs font-semibold text-indigo-300">
                    <span>{cat.seatHintVi}</span>
                    <ArrowRight className="h-4 w-4 shrink-0" />
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Bước 2: Chọn game đúng dòng */}
      {step === 2 && experienceDescriptor && (
        <section className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-white">
                Bước 2: Chọn trò chơi ({experienceDescriptor.labelVi})
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                {selectedCategory === 'duel_1v1' || selectedCategory === 'party_ffa'
                  ? 'Chọn 1 trò chơi để mở bàn — ở bước sau bạn sẽ chỉnh số ghế & luật riêng của trò đó.'
                  : 'Có thể chọn 1 trò chơi nhanh hoặc chọn nhiều trò để ghép chuỗi vòng đấu liên tiếp!'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Đổi dòng game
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
          ) : filteredGames.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {filteredGames.map((game) => {
                const checked = selectedGameVersionIds.includes(game.gameVersionId);
                const orderIndex = selectedGameVersionIds.indexOf(game.gameVersionId);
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
                      {checked ? (
                        <span className="shrink-0 whitespace-nowrap rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                          {selectedCategory === 'elimination' || selectedCategory === 'score_attack'
                            ? `Vòng ${orderIndex + 1} ✓`
                            : 'Đang chọn ✓'}
                        </span>
                      ) : selectedCategory === 'elimination' ||
                        selectedCategory === 'score_attack' ? (
                        <span className="shrink-0 whitespace-nowrap rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 text-[11px] font-semibold text-slate-300">
                          + Thêm vòng
                        </span>
                      ) : null}
                    </div>
                    {game.description && (
                      <p className="text-xs leading-relaxed text-slate-300">{game.description}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="rounded-md bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-indigo-300">
                        {selectedCategory === 'duel_1v1'
                          ? '1 chọi 1 · Trần 2 ghế (hoặc nhánh tối đa 32 người)'
                          : selectedCategory === 'party_ffa'
                            ? `Tối đa ${game.maxPlayers} người chơi · Bấm Sẵn sàng là chơi`
                            : 'Tối đa 100 người · Bấm Sẵn sàng là thi'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-5 text-sm text-slate-300">
              Chưa có trò chơi nào cho dòng này.
            </div>
          )}

          <div className="flex justify-end pt-2">
            <button
              type="button"
              disabled={selectedGames.length === 0}
              onClick={() => setStep(3)}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-extrabold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              Tiếp tục chỉnh luật &amp; mở bàn
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>
      )}

      {/* Bước 3: Chỉnh luật riêng đúng game & Mở bàn */}
      {step === 3 && selectedCategory && experienceDescriptor && (
        <form
          onSubmit={(e) => void handleCreateSubmit(e)}
          className="space-y-6 rounded-2xl border border-slate-800 bg-slate-900/70 p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-white">
                Bước 3: Thiết lập bàn chơi &amp; Luật riêng
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                {experienceDescriptor.labelVi} ·{' '}
                <strong className="text-emerald-300">
                  {selectedGames.map((g) => g.name).join(' → ')}
                </strong>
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

          {isLoadingGames ? (
            <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-5 text-sm text-slate-300">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
              Đang chuẩn bị cấu hình trò chơi...
            </div>
          ) : (
            <>
              {/* Khối 1: Số ghế / Thể thức khớp đúng từng dòng game */}
              <div className="space-y-4 rounded-2xl border border-indigo-500/30 bg-slate-950/75 p-4 sm:p-5">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-indigo-300">
                  <Users className="h-4 w-4" />
                  <span>Cấu hình số ghế &amp; Nhịp thi đấu</span>
                </div>

                {selectedCategory === 'duel_1v1' && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="sm:col-span-2 grid gap-2.5 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => setIsDuelBracket(false)}
                        className={`rounded-xl border p-3.5 text-left transition ${
                          !isDuelBracket
                            ? 'border-emerald-400 bg-emerald-500/15 text-white'
                            : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <p className="text-xs font-extrabold">Bàn Tay Đôi (Đúng 2 ghế chơi)</p>
                        <p className="mt-1 text-[11px] text-slate-300">
                          Vào đủ 2 người chiến ngay, có thể gọi Bot AI. Bạn vào sau ngồi xem trực
                          tiếp chờ đổi ghế!
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => setIsDuelBracket(true)}
                        className={`rounded-xl border p-3.5 text-left transition ${
                          isDuelBracket
                            ? 'border-indigo-400 bg-indigo-500/15 text-white'
                            : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <p className="text-xs font-extrabold">
                          Giải Đấu Chia Nhánh (Trần 32 người)
                        </p>
                        <p className="mt-1 text-[11px] text-slate-300">
                          Không cần đăng ký trước số người — cứ vào bấm Sẵn sàng là tự chia cặp 1v1
                          loại trực tiếp!
                        </p>
                      </button>
                    </div>

                    <div>
                      <span className="block text-xs font-medium text-slate-300">
                        Thời gian suy nghĩ mỗi nước
                      </span>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {TURN_TIME_OPTIONS.map((sec) => (
                          <button
                            key={sec}
                            type="button"
                            onClick={() => setTurnDurationSeconds(sec)}
                            className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                              turnDurationSeconds === sec
                                ? 'border-emerald-400 bg-emerald-500 text-slate-950'
                                : 'border-slate-700 bg-slate-900 text-slate-300'
                            }`}
                          >
                            {sec} giây
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {selectedCategory === 'party_ffa' && primarySingleGame && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-100">
                      <p className="font-extrabold">
                        Giới hạn trần: tối đa {resolvedMaxPlayers} ghế chơi
                      </p>
                      <p className="mt-1 text-[11px] leading-relaxed text-emerald-200/90">
                        Không cần đăng ký trước số người! Bao nhiêu bạn vào sảnh bấm{' '}
                        <strong>Sẵn sàng</strong> (tối thiểu {primarySingleGame.minPlayers} người)
                        là từng đó người vào chơi. Đủ trần {resolvedMaxPlayers}/{resolvedMaxPlayers}{' '}
                        ghế thì người vào sau tự động lên <strong>ghế khán giả</strong> và có thể
                        xin đổi chỗ.
                      </p>
                    </div>

                    {primarySingleGame.gameKey !== 'draw-and-guess' && (
                      <div>
                        <span className="block text-xs font-medium text-slate-300">
                          Thời gian mỗi lượt (Hết giờ tự đi/rút bài chống kẹt bàn)
                        </span>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {TURN_TIME_OPTIONS.map((sec) => (
                            <button
                              key={sec}
                              type="button"
                              onClick={() => setTurnDurationSeconds(sec)}
                              className={`rounded-lg border px-3 py-2 text-xs font-bold transition ${
                                turnDurationSeconds === sec
                                  ? 'border-indigo-400 bg-indigo-500 text-white'
                                  : 'border-slate-700 bg-slate-900 text-slate-300'
                              }`}
                            >
                              {sec}s / lượt
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {(selectedCategory === 'elimination' || selectedCategory === 'score_attack') && (
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3.5 text-xs text-indigo-100">
                      <p className="font-extrabold">Giới hạn trần: {resolvedMaxPlayers} người</p>
                      <p className="mt-1 text-[11px] text-indigo-200/90">
                        Không cần đăng ký trước — ai vào sảnh bấm <strong>Sẵn sàng</strong> sẽ vào
                        thi đấu ngay khi Chủ phòng bắt đầu.
                      </p>
                    </div>

                    <div>
                      <label
                        htmlFor="wizard-stage-duration"
                        className="block text-xs font-medium text-slate-300"
                      >
                        Thời lượng mỗi vòng
                      </label>
                      <select
                        id="wizard-stage-duration"
                        value={stageDurationSeconds}
                        onChange={(e) => setStageDurationSeconds(Number(e.target.value))}
                        className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-white outline-none focus:border-indigo-400"
                      >
                        <option value={90}>1 phút 30 giây (Siêu tốc)</option>
                        <option value={180}>3 phút (Tiêu chuẩn)</option>
                        <option value={300}>5 phút (Thong thả)</option>
                      </select>
                    </div>

                    {selectedCategory === 'score_attack' && (
                      <div>
                        <label
                          htmlFor="wizard-score-attempts"
                          className="block text-xs font-medium text-slate-300"
                        >
                          Số lượt thử &amp; Cách lấy điểm
                        </label>
                        <div className="mt-1.5 flex gap-2">
                          <select
                            id="wizard-score-attempts"
                            value={scoreMaxAttempts}
                            onChange={(e) => setScoreMaxAttempts(Number(e.target.value))}
                            className="w-1/2 rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs font-semibold text-white outline-none focus:border-indigo-400"
                          >
                            <option value={1}>1 lượt</option>
                            <option value={3}>3 lượt</option>
                            <option value={5}>5 lượt</option>
                          </select>
                          <select
                            aria-label="Cách tổng hợp điểm"
                            value={scoreAggregation}
                            onChange={(e) =>
                              setScoreAggregation(e.target.value === 'sum' ? 'sum' : 'best')
                            }
                            className="w-1/2 rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs font-semibold text-white outline-none focus:border-indigo-400"
                          >
                            <option value="best">Lấy cao nhất</option>
                            <option value="sum">Cộng tổng</option>
                          </select>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Khối 2: Luật riêng động của từng trò chơi đã chọn */}
              {selectedGames.some((g) => g.uiConfigFields.length > 0) && (
                <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-950/65 p-4 sm:p-5">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-300">
                    <Settings2 className="h-4 w-4" />
                    <span>Tùy chỉnh luật riêng của trò chơi</span>
                  </div>

                  <div className="space-y-4">
                    {selectedGames.map((game) => {
                      if (game.uiConfigFields.length === 0) return null;
                      const currentCfg = gameConfigsByVersion[game.gameVersionId] ?? {};
                      return (
                        <div key={game.gameVersionId} className="space-y-3">
                          {selectedGames.length > 1 && (
                            <p className="text-xs font-bold text-indigo-200">{game.name}</p>
                          )}
                          <div className="grid gap-3 sm:grid-cols-2">
                            {game.uiConfigFields.map((field) => {
                              const rawVal = currentCfg[field.key] ?? field.defaultValue;
                              if (field.kind === 'boolean') {
                                return (
                                  <label
                                    key={field.key}
                                    className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-800 bg-slate-900/80 p-3 text-xs text-slate-200"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={Boolean(rawVal)}
                                      onChange={(e) =>
                                        handleUpdateConfigField(
                                          game.gameVersionId,
                                          field,
                                          e.target.checked,
                                        )
                                      }
                                      className="mt-0.5 h-4 w-4 rounded border-slate-600 accent-emerald-500"
                                    />
                                    <div>
                                      <span className="font-bold text-white">{field.labelVi}</span>
                                      {field.hintVi && (
                                        <p className="mt-0.5 text-[11px] text-slate-400">
                                          {field.hintVi}
                                        </p>
                                      )}
                                    </div>
                                  </label>
                                );
                              }

                              if (field.kind === 'select' && field.options) {
                                return (
                                  <div key={field.key}>
                                    <label className="block text-xs font-medium text-slate-300">
                                      {field.labelVi}
                                    </label>
                                    <select
                                      value={String(rawVal)}
                                      onChange={(e) =>
                                        handleUpdateConfigField(
                                          game.gameVersionId,
                                          field,
                                          e.target.value,
                                        )
                                      }
                                      className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-white outline-none focus:border-indigo-400"
                                    >
                                      {field.options.map((opt) => (
                                        <option key={String(opt.value)} value={String(opt.value)}>
                                          {opt.labelVi}
                                        </option>
                                      ))}
                                    </select>
                                    {field.hintVi && (
                                      <p className="mt-1 text-[11px] text-slate-400">
                                        {field.hintVi}
                                      </p>
                                    )}
                                  </div>
                                );
                              }

                              return (
                                <div key={field.key}>
                                  <label className="block text-xs font-medium text-slate-300">
                                    {field.labelVi}
                                  </label>
                                  <input
                                    type="number"
                                    min={field.min}
                                    max={field.max}
                                    step={field.step ?? 1}
                                    value={Number(rawVal)}
                                    onChange={(e) =>
                                      handleUpdateConfigField(
                                        game.gameVersionId,
                                        field,
                                        Number(e.target.value),
                                      )
                                    }
                                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-white outline-none focus:border-indigo-400"
                                  />
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Khối 3: Thông tin phòng & quyền truy cập */}
              <div className="grid gap-4 sm:grid-cols-2">
                {(!viewer || viewer.isGuest) && (
                  <div>
                    <label
                      htmlFor="host-nickname"
                      className="block text-xs font-medium text-slate-300"
                    >
                      Biệt danh Chủ phòng của bạn (tùy chọn)
                    </label>
                    <input
                      id="host-nickname"
                      type="text"
                      maxLength={32}
                      placeholder="Để trống sẽ tự đặt User ngẫu nhiên"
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
                      primarySingleGame
                        ? `VD: Bàn ${primarySingleGame.name} Tối Nay`
                        : 'VD: Đấu Trường Cuối Tuần'
                    }
                    value={roomName}
                    onChange={(e) => setRoomName(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-indigo-400"
                  />
                </div>

                <div>
                  <label
                    htmlFor="room-visibility"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Hiển thị phòng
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
                    <option value="public">Công khai (hiện trên Sảnh Phòng Đang Mở)</option>
                    <option value="unlisted">Ẩn khỏi sảnh (chỉ ai có link / mã mới thấy)</option>
                    <option value="private">Phòng kín riêng tư</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="room-password"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Mật khẩu bàn (bỏ trống nếu mở tự do)
                  </label>
                  <input
                    id="room-password"
                    type="password"
                    minLength={4}
                    maxLength={128}
                    autoComplete="new-password"
                    placeholder="Để trống cho bạn bè vào 1 chạm"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-indigo-400"
                  />
                </div>

                {selectedPlayMode !== 'head_to_head' && (
                  <label className="sm:col-span-2 flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-xs text-slate-200">
                    <input
                      type="checkbox"
                      checked={allowSpectators}
                      onChange={(e) => setAllowSpectators(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-600 accent-indigo-500"
                    />
                    <Eye className="h-4 w-4 shrink-0 text-indigo-300" />
                    <span>Cho phép Khán giả vào xem bảng xếp hạng trực tiếp</span>
                  </label>
                )}

                <div className="sm:col-span-2">
                  <label
                    htmlFor="room-description"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Lời nhắn sảnh phòng (tùy chọn)
                  </label>
                  <input
                    id="room-description"
                    type="text"
                    maxLength={200}
                    placeholder="VD: Vào đủ làm 3 ván nhé anh em!"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white outline-none transition focus:border-indigo-400"
                  />
                </div>
              </div>
            </>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-4">
            <p className="text-xs text-slate-400">
              Mở bàn xong có sẵn Mã mời, Link 1 chạm và nút thêm Bot AI trong sảnh!
            </p>
            <button
              type="submit"
              disabled={isSubmitting || isLoadingGames}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-6 py-3 text-sm font-extrabold text-slate-950 shadow-sm transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Mở bàn chơi ngay!
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
