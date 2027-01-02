'use client';

import type {
  AdvancementRule,
  GameCatalogItem,
  MatchPrivateStateEvent,
  MatchView,
  PlayerAttemptView,
  PlayerIdentity,
  PlayerStageSessionView,
  RoomSnapshot,
  StageBrief,
  StageLeaderboardView,
} from '@thanhgaming/contracts';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Crown,
  Flag,
  Gamepad2,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  Trophy,
} from 'lucide-react';
import { memo, type FormEvent, useCallback, useEffect, useRef, useReducer, useState } from 'react';
import type { Socket } from 'socket.io-client';
import dynamic from 'next/dynamic';
import { GameGuide } from '@/features/games/game-guide';
import { emptyMatchState, reduceMatches } from './match-state';
import { CountdownOverlay } from '@/features/tournament/countdown-overlay';
import { playWinFanfare } from '@/lib/sound-effects';
import {
  ApiClientError,
  createTournamentStage,
  deleteTournamentStage,
  fetchCompatibleGames,
  fetchMyStageSession,
  fetchStageLeaderboard,
  fetchStageMatches,
  finalizeStage,
  rematchRoom,
  startStage,
  startStageAttempt,
  submitStageAttempt,
} from '@/lib/api-client';
import { STAGE_STATUS_LABELS } from '@/lib/labels';
import {
  recordServerNow,
  useServerCountdownSeconds,
  useServerTimeReached,
} from '@/lib/server-clock';

function LoadingGame() {
  return (
    <p
      role="status"
      className="flex min-h-56 items-center justify-center gap-2 text-sm text-indigo-200"
    >
      <Loader2 className="size-5 animate-spin" /> Đang chuẩn bị bàn chơi…
    </p>
  );
}

const loaders = {
  caro: () => import('@/features/games/caro-board').then((m) => m.CaroBoard),
  'co-ca-ngua': () => import('@/features/games/co-ca-ngua-board').then((m) => m.CoCaNguaBoard),
  'draw-and-guess': () =>
    import('@/features/games/draw-and-guess-board').then((m) => m.DrawAndGuessBoard),
  uno: () => import('@/features/games/uno-board').then((m) => m.UnoBoard),
  'exploding-kittens': () =>
    import('@/features/games/exploding-kittens-board').then((m) => m.ExplodingKittensBoard),
  'sliding-puzzle': () =>
    import('@/features/games/sliding-puzzle-game').then((m) => m.SlidingPuzzleGame),
  'pikachu-matching': () => import('@/features/games/pikachu-game').then((m) => m.PikachuGame),
  'block-blast': () => import('@/features/games/block-blast-game').then((m) => m.BlockBlastGame),
  'flappy-bird': () =>
    import('@/features/games/flappy-bird-canvas').then((m) => m.FlappyBirdCanvas),
};
const boards = {
  caro: dynamic(loaders['caro'], { loading: LoadingGame }),
  'co-ca-ngua': dynamic(loaders['co-ca-ngua'], { loading: LoadingGame }),
  'draw-and-guess': dynamic(loaders['draw-and-guess'], { loading: LoadingGame }),
  uno: dynamic(loaders['uno'], { loading: LoadingGame }),
  'exploding-kittens': dynamic(loaders['exploding-kittens'], { loading: LoadingGame }),
};
const SlidingPuzzleGame = dynamic(loaders['sliding-puzzle'], { loading: LoadingGame });
const PikachuGame = dynamic(loaders['pikachu-matching'], { loading: LoadingGame });
const BlockBlastGame = dynamic(loaders['block-blast'], { loading: LoadingGame });
const FlappyBirdCanvas = dynamic(loaders['flappy-bird'], { loading: LoadingGame });

interface TournamentArenaProps {
  readonly snapshot: RoomSnapshot;
  readonly viewer: PlayerIdentity | null;
  readonly socket: Socket | null;
  readonly reconnectNonce: number;
  readonly onSnapshotRefresh: () => Promise<void>;
}

function formatSecondsFromMs(ms: number | null): string {
  if (ms === null) return '—';
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatCountdown(remainingSec: number): string {
  const clamped = Math.max(0, remainingSec);
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const StageCountdownBadge = memo(function StageCountdownBadge({
  deadlineIso,
}: {
  readonly deadlineIso: string;
}) {
  const remainingSeconds = useServerCountdownSeconds(deadlineIso);

  return (
    <span className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 font-mono text-xs font-bold text-amber-200">
      <Clock className="h-3.5 w-3.5 text-amber-400" />
      {formatCountdown(remainingSeconds)}
    </span>
  );
});

export const TournamentArena = memo(function TournamentArena({
  snapshot,
  viewer,
  socket,
  reconnectNonce,
  onSnapshotRefresh,
}: TournamentArenaProps) {
  const { room, tournament, currentStage } = snapshot;
  const viewerRole = room.viewerRole;
  const isHostAdmin =
    Boolean(viewer && room.ownerPlayerId === viewer.id) ||
    viewerRole === 'owner' ||
    viewerRole === 'co_host';
  const isSpectator = viewerRole === 'spectator' || viewerRole === null;

  const [selectedStageId, setSelectedStageId] = useState<string | null>(
    currentStage?.id ?? tournament?.stages[0]?.id ?? null,
  );

  // Sync selectedStageId if a new currentStage starts
  const activeStage: StageBrief | null =
    tournament?.stages.find((s) => s.status === 'running') ??
    tournament?.stages.find((s) => s.id === selectedStageId) ??
    currentStage ??
    tournament?.stages[0] ??
    null;

  // Add Stage Builder state
  const [builderOpen, setBuilderOpen] = useState(false);
  const [compatibleGames, setCompatibleGames] = useState<readonly GameCatalogItem[]>([]);
  const [chosenGameVersionId, setChosenGameVersionId] = useState('');
  const [stageTitle, setStageTitle] = useState('');
  const [durationSec, setDurationSec] = useState(180);
  const [maxAttempts, setMaxAttempts] = useState(room.playMode === 'score_attack' ? 3 : 1);
  const [advancementChoice, setAdvancementChoice] = useState<'pct50' | 'top2' | 'top4' | 'top1'>(
    'pct50',
  );
  const [isCreatingStage, setIsCreatingStage] = useState(false);

  // Stage lifecycle actions
  const [isStartingStage, setIsStartingStage] = useState(false);
  const [isFinalizingStage, setIsFinalizingStage] = useState(false);
  const [deletingStageId, setDeletingStageId] = useState<string | null>(null);
  const [isRematching, setIsRematching] = useState(false);
  const [arenaMessage, setArenaMessage] = useState<{
    readonly kind: 'success' | 'error';
    readonly text: string;
  } | null>(null);

  // Live Gameplay State
  const [{ matches: stageMatches }, dispatchMatches] = useReducer(reduceMatches, emptyMatchState);
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);

  const [mySession, setMySession] = useState<PlayerStageSessionView | null>(null);
  const [loadedSessionStageId, setLoadedSessionStageId] = useState<string | null>(null);
  const [activeAttempt, setActiveAttempt] = useState<PlayerAttemptView | null>(null);
  const [isStartingAttempt, setIsStartingAttempt] = useState(false);
  const [isSubmittingAttempt, setIsSubmittingAttempt] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [leaderboard, setLeaderboard] = useState<StageLeaderboardView | null>(null);
  const matchesCountRef = useRef(0);
  const activeStageIdRef = useRef<string | null>(null);
  const finalBoardStageRef = useRef<string | null>(null);
  const pendingSubmitRef = useRef<{
    readonly attemptId: string;
    readonly stageId: string;
    readonly idempotencyKey: string;
    readonly submission: Record<string, unknown>;
  } | null>(null);
  const fanfareTournamentRef = useRef<string | null>(null);

  useEffect(() => {
    if (
      tournament?.status === 'completed' &&
      tournament.winnerPlayerId &&
      fanfareTournamentRef.current !== tournament.id
    ) {
      fanfareTournamentRef.current = tournament.id;
      playWinFanfare();
    }
  }, [tournament?.id, tournament?.status, tournament?.winnerPlayerId]);

  // Load compatible games when Host opens Stage Builder (or when tournament has 0 stages)
  const shouldLoadGames = isHostAdmin && (builderOpen || (tournament?.stages.length ?? 0) === 0);
  useEffect(() => {
    if (!shouldLoadGames) return;
    const controller = new AbortController();
    void fetchCompatibleGames(room.playMode, undefined, controller.signal)
      .then((res) => {
        setCompatibleGames(res.items);
        if (res.items[0]) {
          setChosenGameVersionId((prev) => prev || res.items[0]!.gameVersionId);
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [room.playMode, shouldLoadGames]);

  // Load stage matches / player session / leaderboard whenever activeStage changes or socket reconnects
  const activeStageId = activeStage?.id ?? null;
  const matches = stageMatches[0]?.stageId === activeStageId ? stageMatches : [];
  const activeStageStatus = activeStage?.status ?? null;
  const viewerId = viewer?.id ?? null;
  const gameKey = activeStage?.gameKey;
  const isPlaying = activeStageStatus === 'running';
  const startAt = isPlaying ? activeStage?.scheduledStartAt : null;
  const hasStarted = useServerTimeReached(startAt);
  const preparing = Boolean(startAt && !hasStarted);
  const timeUp = useServerTimeReached(
    isPlaying && room.playMode !== 'head_to_head' ? activeStage?.deadlineAt : null,
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryLoad, setRetryLoad] = useState(0);

  useEffect(() => {
    if (gameKey && Object.hasOwn(loaders, gameKey) && activeStageStatus !== 'completed') {
      void loaders[gameKey as keyof typeof loaders]().catch(() => undefined);
    }
  }, [gameKey, activeStageStatus]);

  useEffect(() => {
    if (isPlaying) window.scrollTo({ top: 0 });
  }, [isPlaying, activeStageId]);

  useEffect(() => {
    activeStageIdRef.current = activeStageId;
    matchesCountRef.current = matches.length;
  }, [activeStageId, matches.length]);

  useEffect(() => {
    if (!activeStageId || !activeStageStatus) return;
    if (activeStageStatus === 'draft' || activeStageStatus === 'ready') {
      return;
    }

    const controller = new AbortController();
    void (async () => {
      try {
        const boardPromise =
          room.playMode === 'head_to_head' && activeStageStatus === 'running'
            ? Promise.resolve(null)
            : fetchStageLeaderboard(activeStageId, controller.signal).catch(() => null);

        if (room.playMode === 'head_to_head') {
          const [matchList, board] = await Promise.all([
            fetchStageMatches(activeStageId, controller.signal),
            boardPromise,
          ]);
          if (controller.signal.aborted) return;
          setLoadError(null);
          dispatchMatches({ type: 'snapshot', matches: matchList });
          if (board) {
            if (board.isFinal) finalBoardStageRef.current = board.stageId;
            setLeaderboard(board);
          }
        } else {
          const [sess, board] = await Promise.all([
            !isSpectator && viewerId
              ? fetchMyStageSession(activeStageId, controller.signal).catch((error: unknown) => {
                  if (error instanceof ApiClientError && error.code === 'ROLE_FORBIDDEN')
                    return null;
                  throw error;
                })
              : Promise.resolve(null),
            boardPromise,
          ]);
          if (controller.signal.aborted) return;
          setLoadError(null);
          setMySession(sess);
          setActiveAttempt(
            sess ? (sess.attempts.find((a) => a.status === 'started') ?? null) : null,
          );
          setLoadedSessionStageId(activeStageId);
          if (board) {
            if (board.isFinal) finalBoardStageRef.current = board.stageId;
            setLeaderboard(board);
          }
        }
      } catch {
        if (!controller.signal.aborted) {
          setLoadError('Chưa tải được dữ liệu vòng đấu.');
        }
      }
    })();

    return () => controller.abort();
  }, [
    activeStageId,
    activeStageStatus,
    isSpectator,
    reconnectNonce,
    retryLoad,
    room.playMode,
    viewerId,
  ]);

  // Listen to live Socket.IO gameplay & stage events without tearing down on stage tab switches
  useEffect(() => {
    if (!socket) return;

    const onStageStarted = (started: StageBrief) => {
      dispatchMatches({ type: 'reset' });
      setSelectedMatchId(null);
      setMySession(null);
      setLoadedSessionStageId(null);
      setActiveAttempt(null);
      setLeaderboard(null);
      setSubmitError(null);
      setIsSubmittingAttempt(false);
      setArenaMessage(null);
      pendingSubmitRef.current = null;
      finalBoardStageRef.current = null;
      setLoadError(null);
      setSelectedStageId(started.id);
      void onSnapshotRefresh();
    };

    const onStageCompleted = () => {
      setActiveAttempt(null);
      void onSnapshotRefresh();
      const curStageId = activeStageIdRef.current;
      if (curStageId && finalBoardStageRef.current !== curStageId) {
        void fetchStageLeaderboard(curStageId)
          .then((b) => {
            if (b.isFinal) finalBoardStageRef.current = b.stageId;
            setLeaderboard(b);
          })
          .catch(() => undefined);
      }
    };

    const onMatchState = (updated: MatchView) => {
      if (updated.stageId !== activeStageIdRef.current) return;
      recordServerNow(updated.serverNow);
      dispatchMatches({ type: 'update', match: updated });
    };
    const onMatchPrivateState = (event: MatchPrivateStateEvent) => {
      dispatchMatches({ type: 'private', event });
    };

    const onMatchCompleted = () => {
      const curStageId = activeStageIdRef.current;
      if (curStageId && room.playMode === 'head_to_head' && matchesCountRef.current !== 1) {
        void fetchStageMatches(curStageId)
          .then((list) => {
            if (list[0]?.stageId === activeStageIdRef.current)
              dispatchMatches({ type: 'snapshot', matches: list });
          })
          .catch(() => undefined);
      }
    };

    const onLeaderboard = (incoming: StageLeaderboardView) => {
      if (incoming.isFinal) {
        finalBoardStageRef.current = incoming.stageId;
      }
      if (incoming.stageId === activeStageIdRef.current) {
        setLeaderboard(incoming);
      }
    };

    socket.on('stage:started', onStageStarted);
    socket.on('stage:completed', onStageCompleted);
    socket.on('match:state', onMatchState);
    socket.on('match:private-state', onMatchPrivateState);
    socket.on('match:completed', onMatchCompleted);
    socket.on('leaderboard:snapshot', onLeaderboard);

    return () => {
      socket.off('stage:started', onStageStarted);
      socket.off('stage:completed', onStageCompleted);
      socket.off('match:state', onMatchState);
      socket.off('match:private-state', onMatchPrivateState);
      socket.off('match:completed', onMatchCompleted);
      socket.off('leaderboard:snapshot', onLeaderboard);
    };
  }, [onSnapshotRefresh, room.playMode, socket]);

  const handleMatchUpdated = useCallback((updated: MatchView) => {
    if (updated.stageId !== activeStageIdRef.current) return;
    recordServerNow(updated.serverNow);
    dispatchMatches({ type: 'update', match: updated });
  }, []);

  const handleResyncMatches = useCallback(() => {
    if (!activeStageId || room.playMode !== 'head_to_head') return;
    void fetchStageMatches(activeStageId)
      .then((list) => {
        if (list[0]?.stageId === activeStageIdRef.current)
          dispatchMatches({ type: 'snapshot', matches: list });
      })
      .catch(() => undefined);
  }, [activeStageId, room.playMode]);

  const executeSubmitPayload = useCallback(
    (payload: {
      readonly attemptId: string;
      readonly stageId: string;
      readonly idempotencyKey: string;
      readonly submission: Record<string, unknown>;
    }) => {
      setSubmitError(null);
      setIsSubmittingAttempt(true);
      void submitStageAttempt(payload.attemptId, payload.idempotencyKey, payload.submission)
        .then((verified) => {
          if (pendingSubmitRef.current !== payload || activeStageIdRef.current !== payload.stageId)
            return;
          pendingSubmitRef.current = null;
          setIsSubmittingAttempt(false);
          setMySession((current) =>
            current?.stageId === payload.stageId
              ? {
                  ...current,
                  attempts: current.attempts.map((a) =>
                    a.attemptId === verified.attemptId ? verified : a,
                  ),
                }
              : current,
          );
          setActiveAttempt(null);
          // Results are confirmed by the POST. Live rankings arrive separately over Socket.IO.
          if (!socket?.connected) {
            void fetchStageLeaderboard(payload.stageId)
              .then((board) => {
                if (board.stageId === activeStageIdRef.current) setLeaderboard(board);
              })
              .catch(() => undefined);
          }
        })
        .catch((err: unknown) => {
          if (pendingSubmitRef.current !== payload || activeStageIdRef.current !== payload.stageId)
            return;
          const msg =
            err instanceof ApiClientError
              ? err.message
              : 'Chưa ghi nhận được kết quả — bấm "Thử gửi lại" nhé.';
          setSubmitError(msg);
          setIsSubmittingAttempt(false);
        });
    },
    [socket],
  );

  const activeAttemptId = activeAttempt?.attemptId ?? null;
  const handleVoidSubmitAttempt = useCallback(
    (submission: Record<string, unknown>) => {
      if (
        !activeAttemptId ||
        !activeStageId ||
        pendingSubmitRef.current?.attemptId === activeAttemptId
      )
        return;
      const payload = {
        attemptId: activeAttemptId,
        stageId: activeStageId,
        idempotencyKey: crypto.randomUUID(),
        submission,
      };
      pendingSubmitRef.current = payload;
      executeSubmitPayload(payload);
    },
    [activeAttemptId, activeStageId, executeSubmitPayload],
  );

  const handleRetrySubmitAttempt = useCallback(() => {
    if (!pendingSubmitRef.current) return;
    executeSubmitPayload(pendingSubmitRef.current);
  }, [executeSubmitPayload]);

  if (!tournament) {
    return null;
  }

  const handleAddStage = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setArenaMessage(null);
    const chosenGame = compatibleGames.find((g) => g.gameVersionId === chosenGameVersionId);
    if (!chosenGame) {
      setArenaMessage({ kind: 'error', text: 'Hãy chọn một trò chơi cho vòng đấu.' });
      return;
    }

    const nextNum = tournament.stages.length + 1;
    const resolvedName = stageTitle.trim() || `Vòng ${nextNum} — ${chosenGame.name}`;

    const advancementRule: AdvancementRule =
      room.playMode === 'head_to_head'
        ? { type: 'bracket_winner' }
        : advancementChoice === 'top1'
          ? { type: 'top_n', value: 1 }
          : advancementChoice === 'top2'
            ? { type: 'top_n', value: 2 }
            : advancementChoice === 'top4'
              ? { type: 'top_n', value: 4 }
              : { type: 'top_percent', value: 50 };

    setIsCreatingStage(true);
    try {
      const created = await createTournamentStage(tournament.id, {
        name: resolvedName,
        gameVersionId: chosenGame.gameVersionId,
        participantFormat: chosenGame.supportedFormats[0] ?? 'solo',
        durationSeconds: durationSec,
        maxAttempts: room.playMode === 'score_attack' ? maxAttempts : 1,
        gameConfig: {},
        advancementRule,
      });
      setStageTitle('');
      setBuilderOpen(false);
      setSelectedStageId(created.id);
      await onSnapshotRefresh();
      setArenaMessage({ kind: 'success', text: `Đã thêm "${created.name}"!` });
    } catch (err) {
      setArenaMessage({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Chưa thể thêm vòng đấu.',
      });
    } finally {
      setIsCreatingStage(false);
    }
  };

  const handleRemoveStage = async (stageId: string) => {
    setArenaMessage(null);
    setDeletingStageId(stageId);
    try {
      await deleteTournamentStage(tournament.id, stageId);
      await onSnapshotRefresh();
    } catch {
      setArenaMessage({ kind: 'error', text: 'Không thể xóa vòng đấu này.' });
    } finally {
      setDeletingStageId(null);
    }
  };

  const handleStartStage = async (stage: StageBrief) => {
    setArenaMessage(null);
    setIsStartingStage(true);
    try {
      const started = await startStage(stage.id);
      setSelectedStageId(started.id);
      await onSnapshotRefresh();
      setArenaMessage({ kind: 'success', text: `${started.name} đã chính thức bắt đầu!` });
    } catch (err) {
      setArenaMessage({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Chưa thể bắt đầu vòng đấu.',
      });
    } finally {
      setIsStartingStage(false);
    }
  };

  const handleFinalizeStage = async (stage: StageBrief) => {
    setArenaMessage(null);
    setIsFinalizingStage(true);
    try {
      await finalizeStage(stage.id);
      await onSnapshotRefresh();
      const board = await fetchStageLeaderboard(stage.id).catch(() => null);
      if (board) setLeaderboard(board);
      setArenaMessage({ kind: 'success', text: `Đã chốt kết quả ${stage.name}!` });
    } catch (err) {
      setArenaMessage({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Chưa thể chốt kết quả lúc này.',
      });
    } finally {
      setIsFinalizingStage(false);
    }
  };

  const handleRematch = async () => {
    if (
      tournament.status !== 'completed' &&
      !window.confirm(
        'Mở ván mới sẽ dừng giải hiện tại và đưa mọi người về sảnh. Bạn muốn tiếp tục?',
      )
    )
      return;
    setArenaMessage(null);
    setIsRematching(true);
    try {
      await rematchRoom(room.id);
      setSelectedStageId(tournament.stages[0]?.id ?? null);
      fanfareTournamentRef.current = null;
      dispatchMatches({ type: 'reset' });
      setSelectedMatchId(null);
      setLeaderboard(null);
      setMySession(null);
      setLoadedSessionStageId(null);
      setActiveAttempt(null);
      setSubmitError(null);
      pendingSubmitRef.current = null;
      finalBoardStageRef.current = null;
      await onSnapshotRefresh();
      setArenaMessage({
        kind: 'success',
        text: 'Đã mở lại sảnh chờ ván mới! Người đang chờ có thể ngồi vào ghế chơi ngay.',
      });
    } catch (err) {
      setArenaMessage({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Chưa mở lại được ván mới lúc này.',
      });
    } finally {
      setIsRematching(false);
    }
  };

  const handleStartMyAttempt = async () => {
    if (!activeStage) return;
    setArenaMessage(null);
    setSubmitError(null);
    pendingSubmitRef.current = null;
    setIsStartingAttempt(true);
    try {
      const res = await startStageAttempt(activeStage.id, crypto.randomUUID());
      if (activeStage.id !== activeStageIdRef.current) return;
      setMySession(res.session);
      setLoadedSessionStageId(activeStage.id);
      setActiveAttempt(res.activeAttempt);
    } catch (err) {
      setArenaMessage({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Chưa thể mở lượt chơi.',
      });
    } finally {
      setIsStartingAttempt(false);
    }
  };

  // Pick match to display for head_to_head
  const myActiveMatch = viewerId
    ? (matches.find(
        (m) => m.status === 'in_progress' && m.sides.some((s) => s.playerId === viewerId),
      ) ??
      matches.find((m) => m.sides.some((s) => s.playerId === viewerId)) ??
      null)
    : null;

  const selectedMatch = selectedMatchId
    ? (matches.find((m) => m.matchId === selectedMatchId) ?? null)
    : null;

  const displayedMatch =
    selectedMatch ??
    myActiveMatch ??
    matches.find((m) => m.status === 'in_progress') ??
    matches[matches.length - 1] ??
    null;

  const MatchBoard =
    gameKey && Object.hasOwn(boards, gameKey) ? boards[gameKey as keyof typeof boards] : null;
  const isLoadingSession =
    !isSpectator &&
    room.playMode !== 'head_to_head' &&
    activeStageStatus === 'running' &&
    activeStageId !== null &&
    loadedSessionStageId !== activeStageId;

  const validatedAttempts = mySession?.attempts.filter((a) => a.status === 'validated') ?? [];
  const canStartAnotherAttempt =
    activeStage?.status === 'running' &&
    !isSpectator &&
    activeAttempt === null &&
    mySession !== null &&
    mySession.attempts.length < mySession.maxAttempts &&
    (room.playMode === 'score_attack' || validatedAttempts.length === 0);

  const podiumEntries: readonly {
    readonly rank: number;
    readonly name: string;
    readonly detail: string;
    readonly isDnf?: boolean;
  }[] =
    tournament.status === 'completed'
      ? leaderboard?.isFinal && leaderboard.stageId === activeStageId && leaderboard.rows.length > 0
        ? leaderboard.rows.slice(0, 3).map((r) => ({
            rank: r.rank,
            name: r.displayName,
            isDnf: r.resultStatus === 'DNF',
            detail:
              r.resultStatus === 'DNF'
                ? 'Chưa hoàn thành'
                : room.playMode === 'elimination'
                  ? formatSecondsFromMs(r.elapsedMs)
                  : room.playMode === 'score_attack' || activeStage?.gameKey === 'draw-and-guess'
                    ? `${r.score ?? 0} điểm`
                    : `${r.score ?? 0} thắng`,
          }))
        : room.seriesScores.length > 0
          ? room.seriesScores.slice(0, 3).map((s, idx) => ({
              rank: idx + 1,
              name: s.displayName,
              detail: `${s.wins} thắng / ${s.gamesPlayed} ván`,
            }))
          : tournament.winnerDisplayName
            ? [{ rank: 1, name: tournament.winnerDisplayName, detail: 'Nhà vô địch' }]
            : []
      : [];

  const allPodiumDnf = podiumEntries.length > 0 && podiumEntries.every((e) => e.isDnf);

  return (
    <section
      aria-label="Khu vực thi đấu"
      className={`min-w-0 space-y-3 rounded-3xl border border-indigo-500/25 bg-slate-900/80 p-2 sm:p-5 ${isPlaying || tournament.status === 'completed' ? 'order-first' : ''}`}
    >
      <CountdownOverlay
        socket={socket}
        stageId={activeStage?.id ?? null}
        scheduledStartAt={activeStage?.scheduledStartAt ?? null}
      />

      {/* Bục Vinh Danh Top 3 & Pháo giấy Confetti */}
      {tournament.status === 'completed' &&
        activeStageId === tournament.stages.at(-1)?.id &&
        podiumEntries.length > 0 && (
          <div className="relative overflow-hidden rounded-2xl border border-amber-400/50 bg-gradient-to-br from-amber-500/20 via-slate-900/90 to-indigo-500/20 p-6 text-center">
            {!allPodiumDnf && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 overflow-hidden"
              >
                {[
                  { left: '8%', delay: '0s', color: 'bg-amber-400' },
                  { left: '20%', delay: '0.4s', color: 'bg-rose-400' },
                  { left: '34%', delay: '0.8s', color: 'bg-cyan-400' },
                  { left: '48%', delay: '0.2s', color: 'bg-emerald-400' },
                  { left: '62%', delay: '0.9s', color: 'bg-violet-400' },
                  { left: '76%', delay: '0.5s', color: 'bg-yellow-300' },
                  { left: '88%', delay: '0.1s', color: 'bg-pink-400' },
                ].map((c, idx) => (
                  <span
                    key={idx}
                    className={`tg-confetti-piece absolute top-0 h-2.5 w-1.5 rounded-sm ${c.color}`}
                    style={{ left: c.left, animationDelay: c.delay }}
                  />
                ))}
              </div>
            )}

            <div className="relative space-y-4">
              <div className="flex flex-col items-center gap-1">
                {allPodiumDnf ? (
                  <Clock className="h-9 w-9 text-slate-300" />
                ) : (
                  <Crown className="h-9 w-9 text-amber-400" />
                )}
                <p className="text-[11px] font-bold uppercase tracking-widest text-amber-300">
                  {allPodiumDnf ? 'Vòng đấu đã kết thúc' : 'Kết quả giải đấu'}
                </p>
                <h2 className="text-2xl font-extrabold text-white sm:text-3xl">
                  {allPodiumDnf
                    ? 'Chưa có người hoàn thành'
                    : (tournament.winnerDisplayName ?? podiumEntries[0]?.name)}
                </h2>
              </div>

              <div className="mx-auto flex max-w-lg justify-center items-end gap-2 pt-2">
                {[
                  podiumEntries.find((e) => e.rank === 2) ?? null,
                  podiumEntries.find((e) => e.rank === 1) ?? podiumEntries[0] ?? null,
                  podiumEntries.find((e) => e.rank === 3) ?? null,
                ].map((entry, slot) => {
                  if (!entry) return null;
                  const isFirst = slot === 1;
                  const isSecond = slot === 0;
                  return (
                    <div
                      key={`rank-${entry.rank}`}
                      className={`min-w-0 max-w-40 flex-1 rounded-t-2xl border border-b-0 px-2 py-3 ${
                        entry.isDnf
                          ? 'min-h-[82px] border-slate-700 bg-slate-800/50 text-slate-200'
                          : isFirst
                            ? 'min-h-[112px] border-amber-400/60 bg-amber-500/25 text-amber-100'
                            : isSecond
                              ? 'min-h-[86px] border-slate-400/50 bg-slate-400/15 text-slate-100'
                              : 'min-h-[72px] border-orange-500/50 bg-orange-500/15 text-orange-100'
                      }`}
                    >
                      <p className="text-lg font-black">
                        {entry.isDnf ? (
                          <Clock className="mx-auto size-6" />
                        ) : (
                          <Trophy
                            className={
                              isFirst
                                ? 'mx-auto size-7 text-amber-300'
                                : isSecond
                                  ? 'mx-auto size-6 text-slate-300'
                                  : 'mx-auto size-6 text-orange-400'
                            }
                          />
                        )}
                      </p>
                      <p className="text-xs font-extrabold">{entry.name}</p>
                      <p className="mt-0.5 text-[10px] font-semibold opacity-85">{entry.detail}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

      {/* Tiêu đề Khu vực Thi đấu + Thêm vòng */}
      {!isPlaying && (tournament.status !== 'completed' || tournament.stages.length > 1) && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Gamepad2 className="h-5 w-5 text-indigo-400" />
            <div>
              <h2 className="text-lg font-extrabold text-white">Vòng thi đấu</h2>
              <p className="text-xs text-slate-400">
                {tournament.stages.length === 0
                  ? isHostAdmin
                    ? 'Hãy chọn trò chơi bên dưới để tạo Vòng 1 cho cả phòng!'
                    : 'Đang chờ Chủ phòng chọn trò chơi mở màn...'
                  : `Giải gồm ${tournament.stages.length} vòng thi đấu`}
              </p>
            </div>
          </div>

          {isHostAdmin &&
            room.playMode !== 'head_to_head' &&
            tournament.status !== 'completed' &&
            tournament.status !== 'cancelled' &&
            tournament.stages.length > 0 && (
              <button
                type="button"
                onClick={() => setBuilderOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-400/40 bg-indigo-500/15 px-3.5 py-2 text-xs font-bold text-indigo-200 transition hover:bg-indigo-500/25"
              >
                <Plus className="h-3.5 w-3.5" />
                {builderOpen ? 'Đóng khung thêm vòng' : 'Thêm vòng tiếp theo'}
              </button>
            )}
        </div>
      )}

      {arenaMessage && (!isPlaying || arenaMessage.kind === 'error') && (
        <div
          role="alert"
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-semibold ${
            arenaMessage.kind === 'success'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
          }`}
        >
          {arenaMessage.kind === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          )}
          <span>{arenaMessage.text}</span>
        </div>
      )}

      {/* Khung tạo vòng đấu dành cho Chủ phòng */}
      {isHostAdmin &&
        !isPlaying &&
        tournament.status !== 'completed' &&
        tournament.status !== 'cancelled' &&
        (builderOpen || tournament.stages.length === 0) && (
          <form
            onSubmit={(e) => void handleAddStage(e)}
            className="space-y-4 rounded-2xl border border-slate-700/80 bg-slate-950/70 p-5"
          >
            <h3 className="text-sm font-bold text-white">
              Thiết lập Vòng {tournament.stages.length + 1}
            </h3>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="sm:col-span-2">
                <label
                  htmlFor="stage-game-select"
                  className="block text-xs font-medium text-slate-300"
                >
                  Chọn trò chơi
                </label>
                <select
                  id="stage-game-select"
                  required
                  value={chosenGameVersionId}
                  onChange={(e) => setChosenGameVersionId(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white outline-none focus:border-indigo-400"
                >
                  {compatibleGames.map((g) => (
                    <option key={g.gameVersionId} value={g.gameVersionId}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="stage-duration"
                  className="block text-xs font-medium text-slate-300"
                >
                  Thời gian mỗi vòng
                </label>
                <select
                  id="stage-duration"
                  value={durationSec}
                  onChange={(e) => setDurationSec(Number(e.target.value))}
                  className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white outline-none focus:border-indigo-400"
                >
                  <option value={90}>1 phút 30 giây</option>
                  <option value={180}>3 phút (Khuyên dùng)</option>
                  <option value={300}>5 phút</option>
                  <option value={600}>10 phút</option>
                </select>
              </div>

              {room.playMode !== 'head_to_head' ? (
                <div>
                  <label
                    htmlFor="stage-advancement"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Cách chọn người đi tiếp
                  </label>
                  <select
                    id="stage-advancement"
                    value={advancementChoice}
                    onChange={(e) =>
                      setAdvancementChoice(e.target.value as 'pct50' | 'top2' | 'top4' | 'top1')
                    }
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white outline-none focus:border-indigo-400"
                  >
                    <option value="pct50">Nửa nhóm dẫn đầu (Top 50%)</option>
                    <option value="top4">Top 4 xuất sắc nhất</option>
                    <option value="top2">Top 2 vào Chung kết</option>
                    <option value="top1">Tìm ngay Nhà vô địch (Top 1)</option>
                  </select>
                </div>
              ) : (
                <div>
                  <span className="block text-xs font-medium text-slate-300">Thể thức</span>
                  <p className="mt-2.5 text-xs font-semibold text-indigo-300">
                    Đấu đối kháng theo bàn chơi
                  </p>
                </div>
              )}

              <div className="sm:col-span-2">
                <label
                  htmlFor="stage-custom-name"
                  className="block text-xs font-medium text-slate-300"
                >
                  Tên vòng (có thể để trống)
                </label>
                <input
                  id="stage-custom-name"
                  type="text"
                  maxLength={120}
                  placeholder={`VD: Vòng ${tournament.stages.length + 1} — Khởi động`}
                  value={stageTitle}
                  onChange={(e) => setStageTitle(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white outline-none focus:border-indigo-400"
                />
              </div>

              {room.playMode === 'score_attack' && (
                <div>
                  <label
                    htmlFor="stage-attempts"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Số lượt bay mỗi người
                  </label>
                  <select
                    id="stage-attempts"
                    value={maxAttempts}
                    onChange={(e) => setMaxAttempts(Number(e.target.value))}
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white outline-none focus:border-indigo-400"
                  >
                    <option value={1}>1 lượt duy nhất</option>
                    <option value={3}>3 lượt (lấy điểm cao nhất)</option>
                    <option value={5}>5 lượt (lấy điểm cao nhất)</option>
                  </select>
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={isCreatingStage || compatibleGames.length === 0}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-4 py-2 text-xs font-bold text-white transition hover:bg-indigo-400 disabled:opacity-50"
              >
                {isCreatingStage && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Lưu Vòng {tournament.stages.length + 1}
              </button>
            </div>
          </form>
        )}

      {/* Thanh danh sách các vòng đấu */}
      {tournament.stages.length > 0 &&
        !isPlaying &&
        (tournament.stages.length > 1 || tournament.status !== 'completed') && (
          <div className="flex flex-wrap gap-2">
            {tournament.stages.map((st) => {
              const isSelected = activeStage?.id === st.id;
              return (
                <div key={st.id} className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (activeStage?.id !== st.id) {
                        dispatchMatches({ type: 'reset' });
                        setSelectedMatchId(null);
                        setMySession(null);
                        setLoadedSessionStageId(null);
                        setActiveAttempt(null);
                        setLeaderboard(null);
                        setSubmitError(null);
                        pendingSubmitRef.current = null;
                        setSelectedStageId(st.id);
                      }
                    }}
                    className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                      isSelected
                        ? 'border-indigo-400 bg-indigo-500/20 text-white'
                        : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <span>{st.name}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] ${
                        st.status === 'running'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : st.status === 'completed'
                            ? 'bg-indigo-500/20 text-indigo-200'
                            : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {STAGE_STATUS_LABELS[st.status]}
                    </span>
                  </button>

                  {isHostAdmin && (st.status === 'draft' || st.status === 'ready') && (
                    <button
                      type="button"
                      title="Xóa vòng này"
                      disabled={deletingStageId === st.id}
                      onClick={() => void handleRemoveStage(st.id)}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-50"
                    >
                      {deletingStageId === st.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

      {/* Bảng điều khiển và bàn chơi của Vòng đang chọn */}
      {activeStage && (
        <div className="space-y-2 sm:space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 py-1">
            <div>
              <h3 className="text-sm font-extrabold text-white sm:text-lg">
                {isPlaying ? activeStage.gameName : activeStage.name}
              </h3>
              {!isPlaying && (
                <p className="mt-0.5 text-xs text-slate-400">
                  {activeStage.name !== activeStage.gameName && (
                    <strong className="text-indigo-300">{activeStage.gameName} · </strong>
                  )}
                  {STAGE_STATUS_LABELS[activeStage.status]}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {isPlaying && room.playMode === 'head_to_head' && (
                <span className="rounded-full bg-emerald-400/10 px-3 py-1 text-xs font-semibold text-emerald-300">
                  Vòng {activeStage.stageNumber}
                </span>
              )}
              {room.playMode !== 'head_to_head' &&
                activeStage.status === 'running' &&
                activeStage.deadlineAt && (
                  <StageCountdownBadge
                    key={activeStage.deadlineAt}
                    deadlineIso={activeStage.deadlineAt}
                  />
                )}

              {isHostAdmin &&
                (activeStage.status === 'ready' || activeStage.status === 'draft') && (
                  <button
                    type="button"
                    disabled={isStartingStage}
                    onClick={() => void handleStartStage(activeStage)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold text-slate-950 shadow-sm transition hover:bg-emerald-400 disabled:opacity-50"
                  >
                    {isStartingStage ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Play className="h-4 w-4 fill-current" />
                    )}
                    Bắt đầu ngay (
                    {
                      snapshot.members.filter(
                        (m) =>
                          m.status === 'active' &&
                          m.role !== 'spectator' &&
                          m.role !== 'referee' &&
                          m.isReady,
                      ).length
                    }{' '}
                    người sẵn sàng)
                  </button>
                )}

              {isHostAdmin &&
                (activeStage.status === 'completed' ||
                  tournament.status === 'completed' ||
                  (room.playMode === 'head_to_head' && displayedMatch?.status === 'completed')) && (
                  <button
                    type="button"
                    disabled={isRematching}
                    onClick={() => void handleRematch()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold text-slate-950 shadow-sm transition hover:bg-emerald-400 disabled:opacity-50"
                  >
                    {isRematching ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <RotateCcw className="h-4 w-4" />
                    )}
                    Mở ván mới
                  </button>
                )}
            </div>
          </div>

          {loadError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-center gap-2 p-3 text-sm text-rose-200"
            >
              {loadError}{' '}
              <button
                type="button"
                className="rounded-lg bg-slate-700 px-4 py-2 font-bold"
                onClick={() => {
                  setLoadError(null);
                  setRetryLoad((v) => v + 1);
                }}
              >
                Tải lại
              </button>
            </div>
          )}
          <GameGuide key={activeStage.id} gameKey={activeStage.gameKey} />
          {preparing && (
            <p role="status" className="text-center text-sm text-indigo-200">
              Sắp bắt đầu, hãy sẵn sàng!
            </p>
          )}
          {/* Màn hình chờ bắt đầu vòng */}
          {(activeStage.status === 'ready' || activeStage.status === 'draft') && (
            <div className="py-6 text-center text-sm text-slate-300">
              {isHostAdmin
                ? 'Chỉ người đã sẵn sàng mới vào ván. Những người còn lại có thể theo dõi.'
                : isSpectator
                  ? 'Bạn đang xem. Hãy xin đổi chỗ trước khi bắt đầu nếu muốn tham gia.'
                  : 'Kiểm tra trạng thái sẵn sàng ở sảnh để vào chơi khi chủ phòng bắt đầu.'}
            </div>
          )}

          {/* Màn hình chơi Đối kháng (Cờ Caro / Cờ Cá Ngựa / UNO / Mèo Nổ) */}
          {room.playMode === 'head_to_head' &&
            (activeStage.status === 'running' || activeStage.status === 'completed') && (
              <div className="space-y-4">
                {matches.length > 1 && (
                  <div className="flex flex-wrap gap-2">
                    {matches.map((m, idx) => {
                      const active = displayedMatch?.matchId === m.matchId;
                      return (
                        <button
                          key={m.matchId}
                          type="button"
                          onClick={() => setSelectedMatchId(m.matchId)}
                          className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                            active
                              ? 'border-indigo-400 bg-indigo-500/20 text-white'
                              : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-700'
                          }`}
                        >
                          Vòng {m.roundNumber} · Bàn {m.matchNumber ?? idx + 1}
                          {m.status === 'in_progress'
                            ? ' (Đang đấu)'
                            : m.status === 'completed'
                              ? ' (Xong)'
                              : ''}
                        </button>
                      );
                    })}
                  </div>
                )}

                {preparing ? null : displayedMatch && MatchBoard ? (
                  <MatchBoard
                    key={displayedMatch.matchId}
                    match={displayedMatch}
                    viewerId={viewerId}
                    socket={socket}
                    onMatchUpdated={handleMatchUpdated}
                    onRequestResync={handleResyncMatches}
                  />
                ) : !loadError && isPlaying ? (
                  <LoadingGame />
                ) : null}
              </div>
            )}

          {/* Màn hình chơi Vượt ải / Đua điểm cao */}
          {!preparing &&
            room.playMode !== 'head_to_head' &&
            activeStage.status === 'running' &&
            (!loadError || activeAttempt) && (
              <div className="space-y-4">
                {isSpectator ? (
                  <p className="py-4 text-center text-sm text-slate-400">
                    Bạn đang ở chế độ Khán giả — theo dõi bảng xếp hạng trực tiếp ngay bên dưới!
                  </p>
                ) : timeUp ? (
                  <p role="status" className="py-4 text-center text-sm text-amber-200">
                    {isSubmittingAttempt
                      ? 'Đang gửi kết quả…'
                      : 'Đã hết giờ. Đang chờ kết quả vòng đấu.'}
                  </p>
                ) : activeAttempt && mySession?.stageId === activeStage.id ? (
                  mySession.gameKey === 'sliding-puzzle' ? (
                    <SlidingPuzzleGame
                      key={activeAttempt.attemptId}
                      seed={mySession.publicSeed}
                      config={mySession.publicConfig}
                      isSubmitting={isSubmittingAttempt}
                      submitError={submitError}
                      onRetrySubmit={handleRetrySubmitAttempt}
                      onComplete={handleVoidSubmitAttempt}
                    />
                  ) : mySession.gameKey === 'pikachu-matching' ? (
                    <PikachuGame
                      key={activeAttempt.attemptId}
                      seed={mySession.publicSeed}
                      config={mySession.publicConfig}
                      isSubmitting={isSubmittingAttempt}
                      submitError={submitError}
                      onRetrySubmit={handleRetrySubmitAttempt}
                      onComplete={handleVoidSubmitAttempt}
                    />
                  ) : mySession.gameKey === 'block-blast' ? (
                    <BlockBlastGame
                      key={activeAttempt.attemptId}
                      publicSeed={mySession.publicSeed}
                      deadlineAt={activeStage.deadlineAt}
                      isSubmitting={isSubmittingAttempt}
                      submitError={submitError}
                      onRetrySubmit={handleRetrySubmitAttempt}
                      onFinishRun={handleVoidSubmitAttempt}
                    />
                  ) : mySession.gameKey === 'flappy-bird' ? (
                    <FlappyBirdCanvas
                      key={activeAttempt.attemptId}
                      publicSeed={mySession.publicSeed}
                      config={mySession.publicConfig}
                      deadlineAt={activeStage.deadlineAt}
                      isSubmitting={isSubmittingAttempt}
                      submitError={submitError}
                      onRetrySubmit={handleRetrySubmitAttempt}
                      onFinishRun={handleVoidSubmitAttempt}
                    />
                  ) : (
                    <p role="alert">Trò chơi này chưa được hỗ trợ.</p>
                  )
                ) : isLoadingSession ? (
                  <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-800 bg-slate-900/70 p-6 text-sm text-slate-300">
                    <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
                    Đang tải lượt chơi…
                  </div>
                ) : !mySession || mySession.stageId !== activeStage.id ? (
                  <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 text-center text-sm text-slate-300">
                    Bạn không có suất thi đấu ở vòng này (có thể bạn đã dừng bước ở vòng trước hoặc
                    vào phòng sau khi vòng đã bắt đầu). Hãy theo dõi bảng xếp hạng trực tiếp bên
                    dưới!
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-6 text-center">
                    {validatedAttempts.length > 0 && (
                      <div className="text-sm text-emerald-200">
                        {room.playMode === 'elimination' ? (
                          <p className="font-bold">
                            Bạn đã hoàn thành thử thách trong{' '}
                            {formatSecondsFromMs(validatedAttempts[0]?.elapsedMs ?? null)}!
                          </p>
                        ) : (
                          <p className="font-bold">
                            Lượt tốt nhất của bạn đạt{' '}
                            {Math.max(...validatedAttempts.map((a) => a.score ?? 0))} điểm · Đã chơi{' '}
                            {mySession.attempts.length}/{mySession.maxAttempts} lượt
                          </p>
                        )}
                      </div>
                    )}

                    {canStartAnotherAttempt && (
                      <button
                        type="button"
                        disabled={isStartingAttempt}
                        onClick={() => void handleStartMyAttempt()}
                        className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-6 py-3 text-sm font-extrabold text-white shadow-lg transition hover:bg-indigo-400 disabled:opacity-50"
                      >
                        {isStartingAttempt ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Play className="h-4 w-4 fill-current" />
                        )}
                        {validatedAttempts.length > 0 ? 'Chơi lượt tiếp theo!' : 'Vào chơi ngay!'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

          <div className="flex empty:hidden justify-end pt-2">
            {isHostAdmin &&
              room.playMode !== 'head_to_head' &&
              activeStage.status === 'running' && (
                <button
                  type="button"
                  disabled={isFinalizingStage}
                  onClick={() => {
                    if (
                      window.confirm(
                        'Chốt vòng ngay? Người còn đang chơi sẽ không thể gửi thêm kết quả.',
                      )
                    )
                      void handleFinalizeStage(activeStage);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300/40 px-4 min-h-10 text-xs font-semibold text-amber-200 transition hover:bg-amber-400/10 disabled:opacity-50"
                >
                  {isFinalizingStage ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Flag className="h-4 w-4" />
                  )}
                  Chốt vòng sớm
                </button>
              )}
          </div>
          {/* Bảng xếp hạng trực tiếp / Tổng kết vòng */}
          {((isPlaying && room.playMode !== 'head_to_head') ||
            activeStage.status === 'completed') &&
            leaderboard &&
            leaderboard.stageId === activeStage.id &&
            leaderboard.rows.length > 0 && (
              <div className="space-y-3 pt-2">
                <div className="flex items-center justify-between">
                  <h4 className="inline-flex items-center gap-2 text-sm font-bold text-white">
                    <Trophy className="h-4 w-4 text-amber-400" />
                    {leaderboard.isFinal ? 'Kết quả vòng đấu' : 'Xếp hạng tạm thời'}
                  </h4>
                </div>

                <div className="divide-y divide-slate-800/80 overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
                  {leaderboard.rows.map((row) => (
                    <div
                      key={row.playerId}
                      className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs sm:text-sm"
                    >
                      <div className="flex items-center gap-3">
                        <span
                          className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-extrabold ${
                            row.rank === 1
                              ? 'bg-amber-500/25 text-amber-300'
                              : row.rank === 2
                                ? 'bg-slate-400/20 text-slate-200'
                                : row.rank === 3
                                  ? 'bg-orange-500/20 text-orange-300'
                                  : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {row.rank}
                        </span>
                        <span className="font-bold text-white">{row.displayName}</span>
                      </div>

                      <div className="flex items-center gap-3">
                        <span className="font-mono text-xs font-semibold text-slate-300">
                          {row.resultStatus === 'DNF'
                            ? leaderboard.isFinal
                              ? 'Chưa hoàn thành'
                              : 'Chưa có kết quả'
                            : room.playMode === 'elimination'
                              ? `${formatSecondsFromMs(row.elapsedMs)}${
                                  row.movesCount ? ` (${row.movesCount} bước)` : ''
                                }`
                              : room.playMode === 'score_attack' ||
                                  activeStage.gameKey === 'draw-and-guess'
                                ? `${row.score ?? 0} điểm`
                                : `${row.score ?? 0} trận thắng`}
                        </span>

                        {leaderboard.isFinal && (
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              row.qualified
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {row.qualified
                              ? tournament.status === 'completed' && row.rank === 1
                                ? 'Vô địch'
                                : 'Đi tiếp'
                              : 'Dừng bước'}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
        </div>
      )}
    </section>
  );
});
