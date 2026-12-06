'use client';

import {
  CreateRoomRequestSchema,
  DisplayNameSchema,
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
  Eye,
  Loader2,
  Sparkles,
  Swords,
  Timer,
  Trophy,
  UserCheck,
  Users,
} from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import {
  ApiClientError,
  createRoom,
  createTournamentStage,
  fetchCompatibleGames,
  fetchMe,
  registerHostAccount,
} from '@/lib/api-client';
import { getPlayModeDescriptor } from '@/lib/env';
import { PARTICIPANT_FORMAT_LABELS, PLAY_MODE_LABELS } from '@/lib/labels';
import { signInWithPassword, signUpWithPassword, subscribeAuthChanges } from '@/lib/supabase-auth';

const MODE_ICONS: Readonly<Record<PlayMode, typeof Swords>> = {
  head_to_head: Swords,
  elimination: Timer,
  score_attack: Trophy,
};

const BRACKET_PRESETS = [4, 8, 16, 32] as const;
const GROUP_PRESETS = [4, 8, 16, 32, 64] as const;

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

  // Inline Host quick auth state (used right inside Step 4 so user never loses form data)
  const [hostAuthMode, setHostAuthMode] = useState<'signup' | 'signin'>('signup');
  const [hostDisplayName, setHostDisplayName] = useState('');
  const [hostEmail, setHostEmail] = useState('');
  const [hostPassword, setHostPassword] = useState('');
  const [isAuthenticatingHost, setIsAuthenticatingHost] = useState(false);
  const [hostAuthFeedback, setHostAuthFeedback] = useState<{
    readonly kind: 'success' | 'error';
    readonly message: string;
  } | null>(null);

  const [catalogGames, setCatalogGames] = useState<readonly GameCatalogItem[]>([]);
  const [isLoadingGames, setIsLoadingGames] = useState(initialModeParam.success);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [selectedGameVersionIds, setSelectedGameVersionIds] = useState<readonly string[]>([]);

  const [selectedFormat, setSelectedFormat] = useState<ParticipantFormat>(() =>
    initialModeParam.success
      ? (getPlayModeDescriptor(initialModeParam.data).typicalFormats[0] ?? 'solo')
      : 'one_vs_one',
  );
  const [headToHeadScale, setHeadToHeadScale] = useState<'solo_1v1' | 'bracket'>('solo_1v1');

  const [roomName, setRoomName] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<RoomVisibility>('public');
  const [password, setPassword] = useState('');
  const [maxPlayers, setMaxPlayers] = useState<number>(() =>
    initialModeParam.success && initialModeParam.data === 'head_to_head' ? 2 : 16,
  );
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
        if (result.items.length > 0) {
          setSelectedGameVersionIds((prev) =>
            prev.length > 0 ? prev : [result.items[0]!.gameVersionId],
          );
          const firstFmt = result.items[0]?.supportedFormats[0];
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
    if (mode === 'head_to_head') {
      setHeadToHeadScale('solo_1v1');
      setMaxPlayers(2);
    } else {
      setMaxPlayers(16);
    }
    if (mode !== selectedPlayMode) {
      setIsLoadingGames(true);
      setCatalogError(null);
    }
    setSelectedPlayMode(mode);
    setSubmitError(null);
    setStep(2);
  };

  const handleInlineHostAuth = async () => {
    setHostAuthFeedback(null);
    setSubmitError(null);
    const trimmedEmail = hostEmail.trim();
    if (!trimmedEmail || hostPassword.length < 6) {
      setHostAuthFeedback({
        kind: 'error',
        message: 'Bạn hãy nhập email và mật khẩu (tối thiểu 6 ký tự) nhé.',
      });
      return;
    }

    setIsAuthenticatingHost(true);
    try {
      if (hostAuthMode === 'signin') {
        await signInWithPassword(trimmedEmail, hostPassword);
        const me = await fetchMe();
        setViewer(me);
        setHostAuthFeedback({
          kind: 'success',
          message: 'Đã đăng nhập Chủ phòng! Giờ bạn bấm "Mở phòng ngay" bên dưới nhé.',
        });
      } else {
        const parsedName = DisplayNameSchema.safeParse(hostDisplayName);
        if (!parsedName.success) {
          setHostAuthFeedback({
            kind: 'error',
            message: parsedName.error.issues[0]?.message ?? 'Bạn hãy nhập biệt danh Chủ phòng nhé.',
          });
          setIsAuthenticatingHost(false);
          return;
        }

        const reg = await registerHostAccount({
          email: trimmedEmail,
          password: hostPassword,
          displayName: parsedName.data,
        }).catch(async (regErr: unknown) => {
          if (regErr instanceof ApiClientError && regErr.status === 409) {
            throw regErr;
          }
          const fallback = await signUpWithPassword(trimmedEmail, hostPassword, parsedName.data);
          return {
            registered: true as const,
            email: trimmedEmail,
            instantSignInReady: !fallback.requiresEmailConfirmation,
          };
        });

        if (reg.instantSignInReady) {
          await signInWithPassword(trimmedEmail, hostPassword);
          const me = await fetchMe();
          setViewer(me);
          setHostAuthFeedback({
            kind: 'success',
            message: 'Tạo tài khoản Chủ phòng thành công! Bấm "Mở phòng ngay" để vào sảnh!',
          });
        } else {
          setHostAuthFeedback({
            kind: 'error',
            message: 'Vui lòng kiểm tra email xác nhận trước khi đăng nhập.',
          });
        }
      }
      setHostPassword('');
    } catch (err) {
      setHostAuthFeedback({
        kind: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Chưa đăng nhập được lúc này, bạn kiểm tra lại email/mật khẩu nhé.',
      });
    } finally {
      setIsAuthenticatingHost(false);
    }
  };

  const effectiveMaxPlayers =
    selectedPlayMode === 'head_to_head' && headToHeadScale === 'solo_1v1' ? 2 : maxPlayers;

  const handleCreateSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);

    if (!selectedPlayMode) {
      setSubmitError('Bạn hãy chọn kiểu thi đấu ở Bước 1 trước nhé.');
      setStep(1);
      return;
    }

    if (!viewer || viewer.isGuest) {
      setSubmitError(
        'Bạn cần đăng nhập hoặc tạo nhanh tài khoản Chủ phòng ở khung bên dưới trước khi bấm Mở phòng nhé!',
      );
      return;
    }

    const parsed = CreateRoomRequestSchema.safeParse({
      playMode: selectedPlayMode,
      name: roomName,
      description,
      visibility,
      password,
      maxPlayers: effectiveMaxPlayers,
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
      const gamesToCreate =
        selectedGameVersionIds.length > 0
          ? selectedGameVersionIds
          : catalogGames[0]
            ? [catalogGames[0].gameVersionId]
            : [];

      if (created.tournamentId && gamesToCreate.length > 0) {
        let idx = 1;
        for (const gvId of gamesToCreate) {
          const gameMeta = catalogGames.find((g) => g.gameVersionId === gvId);
          if (!gameMeta) continue;
          await createTournamentStage(created.tournamentId, {
            name:
              gamesToCreate.length === 1 && headToHeadScale === 'solo_1v1'
                ? `Ván đấu — ${gameMeta.name}`
                : `Vòng ${idx} — ${gameMeta.name}`,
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

  const selectedGameObjects = catalogGames.filter((g) =>
    selectedGameVersionIds.includes(g.gameVersionId),
  );
  const availableFormats: readonly ParticipantFormat[] =
    selectedGameObjects.length > 0
      ? Array.from(new Set(selectedGameObjects.flatMap((g) => g.supportedFormats)))
      : (modeDescriptor?.typicalFormats ?? ['solo']);

  return (
    <div className="space-y-6">
      {!isLoadingViewer && viewer && !viewer.isGuest && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
          <div className="flex items-center gap-2">
            <UserCheck className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>
              Chủ phòng: <strong>{viewer.displayName}</strong> — Bạn đã sẵn sàng mở phòng!
            </span>
          </div>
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
              Chọn kiểu chơi bạn muốn mở bàn cùng bạn bè.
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
                Bấm chọn một hoặc nhiều trò chơi cho phòng của bạn.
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
                        <span className="rounded-full bg-indigo-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-200">
                          Đã chọn ✓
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
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-5 text-sm text-slate-300">
              Chưa có trò chơi nào cho kiểu này.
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
              <h2 className="text-lg font-bold text-white">Bước 3: Chọn hình thức chơi</h2>
              <p className="mt-1 text-xs text-slate-400">
                {selectedPlayMode === 'head_to_head'
                  ? 'Bạn muốn mở bàn Solo 2 người đấu tay đôi hay mở giải nhiều người chia nhánh?'
                  : 'Chọn thể thức phù hợp với nhóm người chơi.'}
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

          {selectedPlayMode === 'head_to_head' ? (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => {
                    setHeadToHeadScale('solo_1v1');
                    setMaxPlayers(2);
                  }}
                  className={`rounded-2xl border p-4 text-left transition ${
                    headToHeadScale === 'solo_1v1'
                      ? 'border-emerald-400 bg-emerald-500/15 text-white'
                      : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-extrabold text-white">
                      Đấu đơn Solo 1 vs 1 (2 người)
                    </span>
                    {headToHeadScale === 'solo_1v1' && (
                      <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                        Đang chọn
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                    Mở bàn đánh tay đôi trực tiếp giữa 2 người chơi. Bạn bè khác vẫn vào làm Khán
                    giả xem từng nước cờ thoải mái!
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setHeadToHeadScale('bracket');
                    if (maxPlayers <= 2) {
                      setMaxPlayers(8);
                    }
                  }}
                  className={`rounded-2xl border p-4 text-left transition ${
                    headToHeadScale === 'bracket'
                      ? 'border-indigo-400 bg-indigo-500/15 text-white'
                      : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-extrabold text-white">
                      Giải đấu loại trực tiếp nhiều người
                    </span>
                    {headToHeadScale === 'bracket' && (
                      <span className="rounded-full bg-indigo-500/20 px-2 py-0.5 text-[11px] font-bold text-indigo-200">
                        Đang chọn
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                    Nhiều người vào phòng (4, 8, 16...), hệ thống tự bốc thăm chia cặp 1v1 đấu đến
                    trận Chung kết.
                  </p>
                </button>
              </div>

              {headToHeadScale === 'bracket' && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                  <p className="text-xs font-bold text-white">Chọn số kỳ thủ tối đa cho giải đấu</p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {BRACKET_PRESETS.map((size) => (
                      <button
                        key={size}
                        type="button"
                        onClick={() => setMaxPlayers(size)}
                        className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                          maxPlayers === size
                            ? 'border-indigo-400 bg-indigo-500 text-white'
                            : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600'
                        }`}
                      >
                        Giải {size} người
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-3">
              {availableFormats.map((fmt) => {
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
          )}

          <div className="flex items-start gap-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <div>
              <p className="text-xs font-bold text-white">Cách tính thắng thua</p>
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
                Kiểu chơi:{' '}
                <strong className="text-indigo-300">{PLAY_MODE_LABELS[selectedPlayMode]}</strong> ·{' '}
                <span>
                  {selectedPlayMode === 'head_to_head' && headToHeadScale === 'solo_1v1'
                    ? 'Đấu đơn Solo 1 vs 1 (2 người)'
                    : `${PARTICIPANT_FORMAT_LABELS[selectedFormat]} (tối đa ${effectiveMaxPlayers} người)`}
                </span>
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
                Tên phòng chơi / giải đấu *
              </label>
              <input
                id="room-name"
                type="text"
                required
                maxLength={120}
                placeholder={
                  selectedPlayMode === 'head_to_head' && headToHeadScale === 'solo_1v1'
                    ? 'VD: Kèo Solo Caro Buổi Tối'
                    : 'VD: Giải Đấu Cuối Tuần Cùng Hội Bạn'
                }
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
                Lời nhắn cho bạn bè (tùy chọn)
              </label>
              <textarea
                id="room-description"
                rows={2}
                maxLength={2000}
                placeholder="VD: Ai thua khao trà sữa nhé!"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white outline-none transition focus:border-indigo-400"
              />
            </div>

            <div>
              <label htmlFor="room-visibility" className="block text-xs font-medium text-slate-300">
                Quyền xem sảnh &amp; bàn chơi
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
                <option value="public">Công khai (ai có link đều vào xem trực tiếp được)</option>
                <option value="unlisted">Chỉ vào bằng mã phòng</option>
                <option value="private">Phòng kín</option>
              </select>
            </div>

            {selectedPlayMode === 'head_to_head' && headToHeadScale === 'solo_1v1' ? (
              <div className="flex flex-col justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-200">
                    <Users className="h-3.5 w-3.5 text-emerald-400" />
                    Solo 1 vs 1 (Đúng 2 người đấu)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setHeadToHeadScale('bracket');
                      setMaxPlayers(8);
                    }}
                    className="text-[11px] font-semibold text-indigo-300 underline hover:text-white"
                  >
                    Đổi sang giải nhiều người
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-emerald-200/80">
                  Khán giả muốn xem vẫn vào phòng xem trực tiếp thoải mái, không tính vào 2 suất thi
                  đấu.
                </p>
              </div>
            ) : (
              <div>
                <label
                  htmlFor="room-max-players"
                  className="block text-xs font-medium text-slate-300"
                >
                  Số người thi đấu tối đa
                </label>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {(selectedPlayMode === 'head_to_head' ? BRACKET_PRESETS : GROUP_PRESETS).map(
                    (preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setMaxPlayers(preset)}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                          maxPlayers === preset
                            ? 'border-indigo-400 bg-indigo-500 text-white'
                            : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-600'
                        }`}
                      >
                        {preset}
                      </button>
                    ),
                  )}
                  <input
                    id="room-max-players"
                    type="number"
                    min={2}
                    max={1000}
                    required
                    value={maxPlayers}
                    onChange={(e) => setMaxPlayers(Math.max(2, Number(e.target.value) || 2))}
                    className="w-24 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white outline-none transition focus:border-indigo-400"
                  />
                </div>
              </div>
            )}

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
              <Eye className="h-4 w-4 shrink-0 text-indigo-300" />
              <span>Cho phép Khán giả vào xem trực tiếp trận đấu</span>
            </label>
          </div>

          {/* Khung Đăng nhập / Tạo nhanh tài khoản Chủ phòng ngay tại chỗ (không làm mất form) */}
          {requiresHostLogin && (
            <div className="space-y-4 rounded-2xl border border-amber-400/40 bg-amber-500/10 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-extrabold text-amber-200">
                    Bước nhỏ cuối cùng: Xác nhận tài khoản Chủ phòng (chỉ 5 giây)
                  </p>
                  <p className="mt-0.5 text-xs text-amber-100/80">
                    Chỉ Chủ phòng cần đăng nhập để giữ quyền điều khiển trận đấu. Bạn bè vào chơi
                    hoặc vào xem không cần tạo tài khoản!
                  </p>
                </div>

                <div className="inline-flex rounded-xl border border-slate-700 bg-slate-950 p-1 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => {
                      setHostAuthMode('signup');
                      setHostAuthFeedback(null);
                    }}
                    className={`rounded-lg px-3 py-1.5 transition ${
                      hostAuthMode === 'signup'
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Tạo nhanh mới
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHostAuthMode('signin');
                      setHostAuthFeedback(null);
                    }}
                    className={`rounded-lg px-3 py-1.5 transition ${
                      hostAuthMode === 'signin'
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Đã có tài khoản
                  </button>
                </div>
              </div>

              {hostAuthFeedback && (
                <div
                  className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                    hostAuthFeedback.kind === 'success'
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                      : 'border-rose-500/40 bg-rose-500/15 text-rose-200'
                  }`}
                >
                  {hostAuthFeedback.message}
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-3">
                {hostAuthMode === 'signup' && (
                  <div>
                    <label
                      htmlFor="inline-host-name"
                      className="block text-xs font-medium text-amber-100"
                    >
                      Biệt danh Chủ phòng *
                    </label>
                    <input
                      id="inline-host-name"
                      type="text"
                      maxLength={32}
                      placeholder="VD: Thành Chủ Xị"
                      value={hostDisplayName}
                      onChange={(e) => setHostDisplayName(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="inline-host-email"
                    className="block text-xs font-medium text-amber-100"
                  >
                    Email *
                  </label>
                  <input
                    id="inline-host-email"
                    type="email"
                    autoComplete="email"
                    placeholder="ban@email.com"
                    value={hostEmail}
                    onChange={(e) => setHostEmail(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                  />
                </div>

                <div>
                  <label
                    htmlFor="inline-host-password"
                    className="block text-xs font-medium text-amber-100"
                  >
                    Mật khẩu (từ 6 ký tự) *
                  </label>
                  <input
                    id="inline-host-password"
                    type="password"
                    autoComplete={hostAuthMode === 'signin' ? 'current-password' : 'new-password'}
                    placeholder="••••••••"
                    value={hostPassword}
                    onChange={(e) => setHostPassword(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={isAuthenticatingHost}
                  onClick={() => void handleInlineHostAuth()}
                  className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-extrabold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
                >
                  {isAuthenticatingHost && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {hostAuthMode === 'signup'
                    ? 'Kích hoạt tài khoản Chủ phòng ngay'
                    : 'Đăng nhập Chủ phòng'}
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-4">
            <p className="text-xs text-slate-400">
              {requiresHostLogin
                ? 'Hãy kích hoạt hoặc đăng nhập Chủ phòng ở khung màu vàng phía trên để mở phòng.'
                : 'Sau khi mở phòng, bạn sẽ có ngay Mã phòng & Link gửi cho người chơi hoặc người xem!'}
            </p>
            <button
              type="submit"
              disabled={isSubmitting || requiresHostLogin}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-6 py-3 text-sm font-extrabold text-slate-950 shadow-sm transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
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
