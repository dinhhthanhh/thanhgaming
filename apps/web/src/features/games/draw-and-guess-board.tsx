'use client';

import {
  DRAW_GUESS_DIFFICULTY_LABELS_VI,
  type DrawAndGuessPrivateView,
  type DrawAndGuessPublicState,
  type DrawCanvasCommand,
  type DrawStrokePoint,
  type MatchDrawCommandEvent,
  type MatchDrawSyncResponse,
  type MatchView,
  type SocketAck,
} from '@thanhgaming/contracts';
import {
  Eraser,
  Eye,
  PaintBucket,
  Palette,
  Pencil,
  RefreshCw,
  Send,
  Trash2,
  Trophy,
  Undo2,
} from 'lucide-react';
import { type FormEvent, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { TurnCountdownPill } from '@/features/games/turn-countdown-pill';
import { dispatchMatchAction } from '@/lib/match-action';
import { playComboSound, playMoveSound } from '@/lib/sound-effects';

interface DrawAndGuessBoardProps {
  readonly match: MatchView;
  readonly viewerId: string | null;
  readonly socket: Socket | null;
  readonly onMatchUpdated: (updated: MatchView) => void;
  readonly onRequestResync?: () => void;
}

const LOGICAL_W = 800;
const LOGICAL_H = 520;
const BG_HEX = '#ffffff';

const SWATCH_COLORS: readonly string[] = [
  '#0f172a',
  '#475569',
  '#94a3b8',
  '#ffffff',
  '#ef4444',
  '#f97316',
  '#f59e0b',
  '#eab308',
  '#22c55e',
  '#10b981',
  '#06b6d4',
  '#3b82f6',
  '#6366f1',
  '#a855f7',
  '#ec4899',
  '#78350f',
];

const BRUSH_SIZES = [4, 8, 16, 28] as const;

function hexToRgba(hex: string): readonly [number, number, number, number] {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return [r, g, b, 255];
}

function floodFillCanvas(
  ctx: CanvasRenderingContext2D,
  nx: number,
  ny: number,
  hexColor: string,
): void {
  const startX = Math.max(0, Math.min(LOGICAL_W - 1, Math.round((nx / 1000) * LOGICAL_W)));
  const startY = Math.max(0, Math.min(LOGICAL_H - 1, Math.round((ny / 1000) * LOGICAL_H)));
  const imageData = ctx.getImageData(0, 0, LOGICAL_W, LOGICAL_H);
  const data = imageData.data;
  const [fillR, fillG, fillB, fillA] = hexToRgba(hexColor);

  const startIdx = (startY * LOGICAL_W + startX) * 4;
  const targetR = data[startIdx] ?? 255;
  const targetG = data[startIdx + 1] ?? 255;
  const targetB = data[startIdx + 2] ?? 255;

  const matchesTarget = (idx: number): boolean =>
    Math.abs((data[idx] ?? 0) - targetR) <= 28 &&
    Math.abs((data[idx + 1] ?? 0) - targetG) <= 28 &&
    Math.abs((data[idx + 2] ?? 0) - targetB) <= 28;

  if (
    Math.abs(targetR - fillR) <= 4 &&
    Math.abs(targetG - fillG) <= 4 &&
    Math.abs(targetB - fillB) <= 4
  ) {
    return;
  }

  const stack: number[] = [startX, startY];
  const visited = new Uint8Array(LOGICAL_W * LOGICAL_H);

  while (stack.length > 0) {
    const y = stack.pop()!;
    const x = stack.pop()!;
    if (x < 0 || x >= LOGICAL_W || y < 0 || y >= LOGICAL_H) continue;
    const pIdx = y * LOGICAL_W + x;
    if (visited[pIdx]) continue;
    const dIdx = pIdx * 4;
    if (!matchesTarget(dIdx)) continue;

    let left = x;
    while (
      left > 0 &&
      !visited[y * LOGICAL_W + left - 1] &&
      matchesTarget((y * LOGICAL_W + left - 1) * 4)
    ) {
      left -= 1;
    }
    let right = x;
    while (
      right < LOGICAL_W - 1 &&
      !visited[y * LOGICAL_W + right + 1] &&
      matchesTarget((y * LOGICAL_W + right + 1) * 4)
    ) {
      right += 1;
    }

    for (let cx = left; cx <= right; cx += 1) {
      const cpIdx = y * LOGICAL_W + cx;
      visited[cpIdx] = 1;
      const cdIdx = cpIdx * 4;
      data[cdIdx] = fillR;
      data[cdIdx + 1] = fillG;
      data[cdIdx + 2] = fillB;
      data[cdIdx + 3] = fillA;
      if (
        y > 0 &&
        !visited[(y - 1) * LOGICAL_W + cx] &&
        matchesTarget(((y - 1) * LOGICAL_W + cx) * 4)
      ) {
        stack.push(cx, y - 1);
      }
      if (
        y < LOGICAL_H - 1 &&
        !visited[(y + 1) * LOGICAL_W + cx] &&
        matchesTarget(((y + 1) * LOGICAL_W + cx) * 4)
      ) {
        stack.push(cx, y + 1);
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);
}

function drawCommand(ctx: CanvasRenderingContext2D, cmd: DrawCanvasCommand): void {
  if (cmd.kind === 'clear') {
    ctx.fillStyle = BG_HEX;
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
    return;
  }
  if (cmd.kind === 'fill') {
    floodFillCanvas(ctx, cmd.x, cmd.y, cmd.color);
    return;
  }
  if (cmd.kind !== 'stroke' || cmd.points.length === 0) return;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = cmd.size;
  ctx.strokeStyle = cmd.tool === 'eraser' ? BG_HEX : cmd.color;
  ctx.fillStyle = cmd.tool === 'eraser' ? BG_HEX : cmd.color;

  const first = cmd.points[0]!;
  const fx = (first[0] / 1000) * LOGICAL_W;
  const fy = (first[1] / 1000) * LOGICAL_H;

  if (cmd.points.length === 1) {
    ctx.beginPath();
    ctx.arc(fx, fy, cmd.size / 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    for (let i = 1; i < cmd.points.length; i += 1) {
      const pt = cmd.points[i]!;
      ctx.lineTo((pt[0] / 1000) * LOGICAL_W, (pt[1] / 1000) * LOGICAL_H);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function replayAllCommands(
  ctx: CanvasRenderingContext2D,
  cmds: readonly DrawCanvasCommand[],
): void {
  ctx.fillStyle = BG_HEX;
  ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
  for (const cmd of cmds) {
    drawCommand(ctx, cmd);
  }
}

export const DrawAndGuessBoard = memo(function DrawAndGuessBoard({
  match,
  viewerId,
  socket,
  onMatchUpdated,
  onRequestResync,
}: DrawAndGuessBoardProps) {
  const [isSending, setIsSending] = useState(false);
  const [guessInput, setGuessInput] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Canvas drawing tool state
  const [tool, setTool] = useState<'brush' | 'eraser' | 'fill'>('brush');
  const [color, setColor] = useState('#0f172a');
  const [brushSize, setBrushSize] = useState<number>(8);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const commandsRef = useRef<DrawCanvasCommand[]>([]);
  const activeStrokeRef = useRef<DrawStrokePoint[] | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const lastTurnIndexRef = useRef<number>(-1);

  const state = match.publicState as DrawAndGuessPublicState | null;
  const priv = match.myPrivateState as DrawAndGuessPrivateView | null;
  const mySide = viewerId ? (match.sides.find((s) => s.playerId === viewerId) ?? null) : null;

  const isDrawer = Boolean(state && mySide && state.drawerSide === mySide.sideNo);
  const canDrawNow = Boolean(
    state && isDrawer && match.status === 'in_progress' && state.phase === 'drawing',
  );
  const currentTurnIndex = state?.turnIndex ?? 0;

  // Keep canvas synced with server RAM buffer on mount & turn change
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (ctx && lastTurnIndexRef.current !== currentTurnIndex) {
      lastTurnIndexRef.current = currentTurnIndex;
      commandsRef.current = [];
      replayAllCommands(ctx, []);
    }

    if (!socket || !state) return;
    socket.emit(
      'match:draw:sync',
      { matchId: match.matchId },
      (ack?: SocketAck<MatchDrawSyncResponse>) => {
        if (!ack?.ok) return;
        const c = canvasRef.current?.getContext('2d');
        if (!c) return;
        if (ack.data.turnIndex === currentTurnIndex) {
          commandsRef.current = [...ack.data.commands];
          replayAllCommands(c, commandsRef.current);
        } else {
          commandsRef.current = [];
          replayAllCommands(c, []);
        }
      },
    );
  }, [currentTurnIndex, match.matchId, socket, state]);

  // Live incoming strokes & turn canvas clears
  useEffect(() => {
    if (!socket) return;
    const onDrawCmd = (evt: MatchDrawCommandEvent) => {
      if (evt.matchId !== match.matchId || evt.turnIndex !== currentTurnIndex) return;
      const ctx = canvasRef.current?.getContext('2d');
      if (!ctx) return;
      if (evt.command.kind === 'clear') {
        commandsRef.current = [];
        replayAllCommands(ctx, []);
      } else if (evt.command.kind === 'undo') {
        commandsRef.current.pop();
        replayAllCommands(ctx, commandsRef.current);
      } else {
        commandsRef.current.push(evt.command);
        drawCommand(ctx, evt.command);
      }
    };
    const onCleared = (evt: { readonly matchId: string }) => {
      if (evt.matchId !== match.matchId) return;
      commandsRef.current = [];
      const ctx = canvasRef.current?.getContext('2d');
      if (ctx) replayAllCommands(ctx, []);
    };
    socket.on('match:draw:command', onDrawCmd);
    socket.on('match:draw:cleared', onCleared);
    return () => {
      socket.off('match:draw:command', onDrawCmd);
      socket.off('match:draw:cleared', onCleared);
    };
  }, [currentTurnIndex, match.matchId, socket]);

  const chatCount = state?.publicChat.length ?? 0;
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [chatCount]);

  const emitCanvasCommand = useCallback(
    (cmd: DrawCanvasCommand) => {
      const ctx = canvasRef.current?.getContext('2d');
      if (ctx) {
        if (cmd.kind === 'clear') {
          commandsRef.current = [];
          replayAllCommands(ctx, []);
        } else if (cmd.kind === 'undo') {
          commandsRef.current.pop();
          replayAllCommands(ctx, commandsRef.current);
        } else {
          commandsRef.current.push(cmd);
          drawCommand(ctx, cmd);
        }
      }
      if (socket?.connected) {
        socket.emit('match:draw:command', {
          matchId: match.matchId,
          turnIndex: currentTurnIndex,
          command: cmd,
        });
      }
    },
    [currentTurnIndex, match.matchId, socket],
  );

  const toNormalizedPoint = (ev: React.PointerEvent<HTMLCanvasElement>): DrawStrokePoint | null => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    const x = Math.max(
      0,
      Math.min(1000, Math.round(((ev.clientX - rect.left) / rect.width) * 1000)),
    );
    const y = Math.max(
      0,
      Math.min(1000, Math.round(((ev.clientY - rect.top) / rect.height) * 1000)),
    );
    return [x, y];
  };

  const handleCanvasPointerDown = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canDrawNow) return;
    ev.preventDefault();
    const pt = toNormalizedPoint(ev);
    if (!pt) return;

    if (tool === 'fill') {
      emitCanvasCommand({ kind: 'fill', color, x: pt[0], y: pt[1] });
      playMoveSound();
      return;
    }

    ev.currentTarget.setPointerCapture(ev.pointerId);
    activeStrokeRef.current = [pt];
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx) {
      drawCommand(ctx, { kind: 'stroke', color, size: brushSize, tool, points: [pt] });
    }
  };

  const handleCanvasPointerMove = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canDrawNow || !activeStrokeRef.current) return;
    const pt = toNormalizedPoint(ev);
    if (!pt) return;
    const pts = activeStrokeRef.current;
    const last = pts[pts.length - 1];
    if (last && Math.hypot(pt[0] - last[0], pt[1] - last[1]) < 4) return;
    if (pts.length >= 150) {
      // Flush chunk smoothly so ultra-long strokes never drop points
      emitCanvasCommand({
        kind: 'stroke',
        color,
        size: brushSize,
        tool: tool === 'fill' ? 'brush' : tool,
        points: [...pts],
      });
      activeStrokeRef.current = [last ?? pt, pt];
      return;
    }
    pts.push(pt);
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx && last) {
      drawCommand(ctx, {
        kind: 'stroke',
        color,
        size: brushSize,
        tool: tool === 'fill' ? 'brush' : tool,
        points: [last, pt],
      });
    }
  };

  const finishStroke = () => {
    const pts = activeStrokeRef.current;
    activeStrokeRef.current = null;
    if (!pts || pts.length === 0) return;
    const cmd: DrawCanvasCommand = {
      kind: 'stroke',
      color,
      size: brushSize,
      tool: tool === 'fill' ? 'brush' : tool,
      points: pts,
    };
    commandsRef.current.push(cmd);
    if (socket?.connected) {
      socket.emit('match:draw:command', {
        matchId: match.matchId,
        turnIndex: currentTurnIndex,
        command: cmd,
      });
    }
  };

  const sendAction = async (action: Record<string, unknown>) => {
    if (isSending) return;
    setError(null);
    setIsSending(true);
    try {
      const updated = await dispatchMatchAction({
        matchId: match.matchId,
        expectedStateVersion: match.stateVersion,
        action,
        socket,
        onRequestResync,
      });
      onMatchUpdated(updated);
      if (action['type'] === 'submit_guess') {
        const nextPub = updated.publicState as DrawAndGuessPublicState | null;
        if (nextPub && mySide && nextPub.guessedSides.includes(mySide.sideNo)) {
          playComboSound(2);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chưa gửi được thao tác.');
    } finally {
      setIsSending(false);
    }
  };

  const handleGuessSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const text = guessInput.trim();
    if (!text) return;
    setGuessInput('');
    void sendAction({ type: 'submit_guess', text });
  };

  const rankedSides = useMemo(() => {
    if (!state) return [];
    return [...match.sides]
      .map((s) => ({
        side: s,
        score: state.scores[String(s.sideNo)] ?? 0,
        earned: state.turnPointsEarned[String(s.sideNo)] ?? 0,
        guessed: state.guessedSides.includes(s.sideNo),
        isDrawerNow: state.drawerSide === s.sideNo,
      }))
      .sort((a, b) => b.score - a.score || a.side.sideNo - b.side.sideNo);
  }, [match.sides, state]);

  const turnHistory = useMemo(() => state?.turnHistory ?? [], [state?.turnHistory]);
  const latestTurn = turnHistory.length > 0 ? turnHistory[turnHistory.length - 1] : null;

  const revealRows = useMemo(() => {
    if (!state) return [];
    return match.sides
      .map((s) => ({
        side: s,
        earned:
          latestTurn?.pointsBySide[String(s.sideNo)] ??
          state.turnPointsEarned[String(s.sideNo)] ??
          0,
        total: state.scores[String(s.sideNo)] ?? 0,
        isDrawer: s.sideNo === state.drawerSide,
        guessed: state.guessedSides.includes(s.sideNo),
      }))
      .sort((a, b) => b.earned - a.earned || b.total - a.total || a.side.sideNo - b.side.sideNo);
  }, [latestTurn, match.sides, state]);

  if (!state) return null;

  const drawerSide = match.sides.find((s) => s.sideNo === state.drawerSide);
  const winnerSide = match.winnerSideNo
    ? match.sides.find((s) => s.sideNo === match.winnerSideNo)
    : null;

  return (
    <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-950/85 p-3.5 sm:p-5">
      {/* Thanh đầu: Vòng, từ khóa / gợi ý gạch chân & đồng hồ */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/90 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-lg bg-indigo-500/20 px-2.5 py-1 font-extrabold text-indigo-200">
            Vòng {state.roundNumber}/{state.totalRounds}
          </span>
          {state.difficulty && (
            <span
              className={`rounded-lg px-2 py-1 font-bold ${
                state.difficulty === 'easy'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : state.difficulty === 'medium'
                    ? 'bg-amber-500/20 text-amber-300'
                    : 'bg-rose-500/20 text-rose-300'
              }`}
            >
              {DRAW_GUESS_DIFFICULTY_LABELS_VI[state.difficulty]} · {state.drawerMaxPoints}đ
              {state.wordCategory ? ` · ${state.wordCategory}` : ''}
            </span>
          )}
        </div>

        <div className="text-center">
          {state.phase === 'choosing_word' ? (
            <p className="text-xs font-bold text-amber-200">
              {isDrawer
                ? 'Hãy chọn từ khóa để bắt đầu vẽ!'
                : `Đang chờ ${drawerSide?.displayName ?? 'người vẽ'} chọn từ...`}
            </p>
          ) : isDrawer || state.phase === 'round_reveal' ? (
            <p className="text-lg font-black tracking-wide text-emerald-300 sm:text-xl">
              {priv?.secretWord ?? state.revealedAnswer ?? state.maskedWord}
            </p>
          ) : (
            <div className="space-y-1">
              <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 font-mono text-lg font-black text-white sm:text-xl">
                {state.maskedWord.split('   ').map((group, gIdx) => (
                  <span key={gIdx} className="inline-flex tracking-[0.16em]">
                    {group}
                  </span>
                ))}
              </div>
              <p className="text-[10px] text-slate-400">
                {state.wordPartLengths.join(' - ')} chữ cái · Đã gợi ý {state.revealedHintCount}/
                {state.maxHints} ký tự
              </p>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {match.status === 'completed' ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-3 py-1 text-xs font-extrabold text-amber-200">
              <Trophy className="h-3.5 w-3.5 text-amber-400" />
              {winnerSide ? winnerSide.displayName : 'Hòa!'}
            </span>
          ) : (
            <TurnCountdownPill
              deadlineAt={match.turnDeadlineAt}
              className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 font-mono text-xs font-bold text-amber-200"
            />
          )}
        </div>
      </div>

      {/* Khu vực chính: Bảng vẽ + Chat & Bảng điểm */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Cột trái: Bảng vẽ + công cụ */}
        <div className="space-y-2.5 lg:col-span-8">
          <div className="relative overflow-hidden rounded-2xl border-2 border-slate-700 bg-white shadow-inner">
            <canvas
              ref={canvasRef}
              width={LOGICAL_W}
              height={LOGICAL_H}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={finishStroke}
              onPointerCancel={finishStroke}
              className={`block aspect-[800/520] w-full touch-none select-none bg-white ${
                canDrawNow ? 'cursor-crosshair' : 'cursor-default'
              }`}
            />

            {/* Lớp chọn từ khóa cho Người vẽ */}
            {state.phase === 'choosing_word' && match.status === 'in_progress' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-slate-950/90 p-4 text-center backdrop-blur-sm">
                {isDrawer && priv?.wordChoices ? (
                  <>
                    <div>
                      <h3 className="text-base font-extrabold text-white sm:text-lg">
                        Chọn từ khóa bạn muốn vẽ!
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-300">
                        Kho <strong>&gt;4.100 từ</strong>: <strong>Từ điển Tiếng Việt</strong> (Dễ
                        +100đ · Trung bình +125đ) &amp; <strong>Ca dao / Tục ngữ</strong> (Khó
                        +150đ)
                      </p>
                    </div>

                    <div className="grid w-full max-w-2xl gap-2.5 sm:grid-cols-3">
                      {priv.wordChoices.map((opt, idx) => (
                        <button
                          key={`${opt.difficulty}-${opt.word}`}
                          type="button"
                          disabled={isSending}
                          onClick={() => void sendAction({ type: 'choose_word', choiceIndex: idx })}
                          className={`flex flex-col items-center justify-between gap-1.5 rounded-xl border-2 p-3 text-center transition hover:scale-105 disabled:opacity-50 ${
                            opt.difficulty === 'easy'
                              ? 'border-emerald-400/70 bg-emerald-500/15 text-emerald-100'
                              : opt.difficulty === 'medium'
                                ? 'border-amber-400/70 bg-amber-500/15 text-amber-100'
                                : 'border-rose-400/70 bg-rose-500/15 text-rose-100'
                          }`}
                        >
                          <span className="text-[10px] font-bold uppercase tracking-wider opacity-90">
                            {DRAW_GUESS_DIFFICULTY_LABELS_VI[opt.difficulty]} · +
                            {opt.drawerMaxPoints}đ
                          </span>
                          <span className="text-sm font-black leading-snug">{opt.word}</span>
                          <span className="rounded-full bg-slate-950/40 px-2 py-0.5 text-[10px] opacity-85">
                            {opt.category}
                          </span>
                        </button>
                      ))}
                    </div>

                    {(priv.rerollsRemaining ?? 0) > 0 && (
                      <button
                        type="button"
                        disabled={isSending}
                        onClick={() => void sendAction({ type: 'reroll_words' })}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-400/50 bg-indigo-500/20 px-3.5 py-2 text-xs font-bold text-indigo-100 hover:bg-indigo-500/30 disabled:opacity-50"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Đổi 3 từ khác ({priv.rerollsRemaining})
                      </button>
                    )}
                  </>
                ) : (
                  <div className="space-y-2">
                    <Palette className="mx-auto h-10 w-10 animate-pulse text-indigo-400" />
                    <p className="text-base font-extrabold text-white">
                      {drawerSide?.displayName ?? 'Người vẽ'} đang chọn từ khóa...
                    </p>
                    <p className="text-xs text-slate-400">
                      Chuẩn bị đoán nhanh không dấu để ăn trọn điểm nhé!
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Lớp công bố đáp án cuối lượt + điểm từng người */}
            {state.phase === 'round_reveal' && (
              <div className="absolute inset-0 flex flex-col items-center justify-start gap-2.5 overflow-y-auto bg-slate-950/92 p-4 text-center backdrop-blur-sm sm:justify-center sm:p-5">
                <div className="flex flex-wrap items-center justify-center gap-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-widest text-amber-300">
                    Đáp án lượt {state.turnIndex + 1} (Vòng {state.roundNumber})
                  </span>
                  {state.difficulty && (
                    <span className="rounded-full bg-indigo-500/25 px-2 py-0.5 text-[10px] font-bold text-indigo-200">
                      {DRAW_GUESS_DIFFICULTY_LABELS_VI[state.difficulty]}
                      {state.wordCategory ? ` · ${state.wordCategory}` : ''}
                    </span>
                  )}
                </div>

                <p className="text-2xl font-black text-emerald-300 sm:text-3xl">
                  {state.revealedAnswer}
                </p>

                {latestTurn?.reasonText && (
                  <p className="text-[11px] font-medium text-slate-300">{latestTurn.reasonText}</p>
                )}

                <div className="mt-1 grid w-full max-w-md gap-1.5">
                  {revealRows.map((r) => {
                    const isMe = Boolean(viewerId && r.side.playerId === viewerId);
                    return (
                      <div
                        key={r.side.sideNo}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-xs ${
                          isMe
                            ? 'border-indigo-400/60 bg-indigo-500/20 text-white'
                            : 'border-slate-800 bg-slate-900/80 text-slate-200'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="truncate font-bold">
                            {r.side.displayName}
                            {isMe ? ' (Bạn)' : ''}
                            {r.side.isBot ? ' 🤖' : ''}
                          </span>
                          <span className="shrink-0 rounded-full bg-slate-950/60 px-1.5 py-0.5 text-[10px] text-slate-300">
                            {r.isDrawer ? '🎨 Họa sĩ' : r.guessed ? '✓ Đoán đúng' : 'Chưa đoán ra'}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-2 font-mono">
                          <span
                            className={`font-black ${
                              r.earned > 0 ? 'text-emerald-300' : 'text-slate-500'
                            }`}
                          >
                            +{r.earned}đ
                          </span>
                          <span className="text-[10px] text-amber-300">Tổng {r.total}đ</span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {match.status === 'in_progress' && (
                  <p className="text-[11px] text-slate-400">Chuẩn bị sang lượt tiếp theo...</p>
                )}
              </div>
            )}
          </div>

          {/* Thanh công cụ vẽ cho Họa sĩ */}
          {canDrawNow && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/80 p-2.5">
              <div className="flex flex-wrap items-center gap-1">
                {SWATCH_COLORS.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    aria-label={`Chọn màu ${swatch}`}
                    onClick={() => {
                      setColor(swatch);
                      if (tool === 'eraser') setTool('brush');
                    }}
                    className={`h-6 w-6 rounded-md border transition ${
                      color === swatch && tool !== 'eraser'
                        ? 'scale-110 border-white ring-2 ring-indigo-400'
                        : 'border-slate-600'
                    }`}
                    style={{ backgroundColor: swatch }}
                  />
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setTool('brush')}
                  aria-label="Cọ vẽ"
                  className={`rounded-lg border p-1.5 ${tool === 'brush' ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200' : 'border-slate-700 text-slate-300'}`}
                >
                  <Pencil className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setTool('fill')}
                  aria-label="Đổ màu"
                  className={`rounded-lg border p-1.5 ${tool === 'fill' ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200' : 'border-slate-700 text-slate-300'}`}
                >
                  <PaintBucket className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setTool('eraser')}
                  aria-label="Tẩy"
                  className={`rounded-lg border p-1.5 ${tool === 'eraser' ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200' : 'border-slate-700 text-slate-300'}`}
                >
                  <Eraser className="h-4 w-4" />
                </button>

                <div className="mx-1 flex items-center gap-1">
                  {BRUSH_SIZES.map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      aria-label={`Cỡ bút ${sz}`}
                      onClick={() => setBrushSize(sz)}
                      className={`flex h-7 w-7 items-center justify-center rounded-lg border ${
                        brushSize === sz ? 'border-indigo-400 bg-indigo-500/25' : 'border-slate-700'
                      }`}
                    >
                      <span
                        className="rounded-full bg-white"
                        style={{
                          width: Math.min(18, sz / 1.5 + 3),
                          height: Math.min(18, sz / 1.5 + 3),
                        }}
                      />
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  aria-label="Hoàn tác nét vừa vẽ"
                  onClick={() => emitCanvasCommand({ kind: 'undo' })}
                  className="rounded-lg border border-slate-700 p-1.5 text-slate-300 hover:bg-slate-800"
                >
                  <Undo2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label="Xóa trắng bảng vẽ"
                  onClick={() => emitCanvasCommand({ kind: 'clear' })}
                  className="rounded-lg border border-rose-500/40 p-1.5 text-rose-300 hover:bg-rose-500/20"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Cột phải: Bảng điểm & Khung chat đoán từ */}
        <div className="flex flex-col gap-3 lg:col-span-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Bảng điểm trực tiếp
            </p>
            <div className="space-y-1.5">
              {rankedSides.map((item, idx) => {
                const isMe = Boolean(viewerId && item.side.playerId === viewerId);
                return (
                  <div
                    key={item.side.sideNo}
                    className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs ${
                      item.guessed
                        ? 'bg-emerald-500/15 text-emerald-100'
                        : item.isDrawerNow
                          ? 'bg-indigo-500/20 text-indigo-100'
                          : isMe
                            ? 'border border-indigo-500/30 bg-slate-900 text-white'
                            : 'bg-slate-950/60 text-slate-200'
                    }`}
                  >
                    <span className="truncate font-bold">
                      #{idx + 1} {item.side.displayName}
                      {isMe ? ' (Bạn)' : ''}
                      {item.side.isBot ? ' 🤖' : ''}
                      {item.isDrawerNow ? ' 🎨' : ''}
                      {item.guessed ? ' ✓' : ''}
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5 font-mono">
                      {item.earned > 0 && (
                        <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-black text-emerald-300">
                          +{item.earned}đ
                        </span>
                      )}
                      <span className="font-extrabold text-amber-300">{item.score}đ</span>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex min-h-[240px] flex-1 flex-col rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <div className="mb-2 flex-1 space-y-1.5 overflow-y-auto pr-1 text-xs max-h-[260px]">
              {state.publicChat.map((entry) => {
                const sender = entry.sideNo
                  ? match.sides.find((s) => s.sideNo === entry.sideNo)?.displayName
                  : null;
                if (entry.kind === 'system') {
                  return (
                    <p
                      key={entry.id}
                      className="rounded-lg bg-indigo-500/10 px-2 py-1 text-[11px] font-semibold text-indigo-200"
                    >
                      {entry.text}
                    </p>
                  );
                }
                if (entry.kind === 'correct') {
                  return (
                    <p
                      key={entry.id}
                      className="rounded-lg bg-emerald-500/15 px-2 py-1 font-bold text-emerald-300"
                    >
                      🎉 {sender ?? 'Người chơi'} {entry.text}
                    </p>
                  );
                }
                return (
                  <p key={entry.id} className="px-1 text-slate-200">
                    <strong className="text-sky-300">{sender ?? 'Khách'}:</strong> {entry.text}
                  </p>
                );
              })}
              <div ref={chatEndRef} />
            </div>

            {/* Thông báo riêng tư: ĐOÁN GẦN ĐÚNG (chỉ mình người đó thấy, KHÔNG hiện lên chat!) */}
            {priv?.privateNotice && (
              <p
                role="status"
                className={`mb-2 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold ${
                  priv.privateNotice.kind === 'close'
                    ? 'border-amber-400/50 bg-amber-500/20 text-amber-200'
                    : 'border-rose-400/50 bg-rose-500/20 text-rose-200'
                }`}
              >
                {priv.privateNotice.text}
              </p>
            )}

            {error && <p className="mb-1 text-[11px] font-semibold text-rose-300">{error}</p>}

            {mySide ? (
              <form onSubmit={handleGuessSubmit} className="flex gap-1.5">
                <input
                  type="text"
                  maxLength={80}
                  disabled={state.phase !== 'drawing' || match.status !== 'in_progress'}
                  placeholder={
                    isDrawer
                      ? 'Nhập chat (cấm lộ đáp án)...'
                      : priv?.hasGuessed
                        ? 'Đã đúng! Chat vui nhé...'
                        : 'Đoán từ không dấu...'
                  }
                  value={guessInput}
                  onChange={(e) => setGuessInput(e.target.value)}
                  className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white outline-none focus:border-emerald-400 disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={
                    isSending ||
                    state.phase !== 'drawing' ||
                    match.status !== 'in_progress' ||
                    !guessInput.trim()
                  }
                  aria-label="Gửi đoán từ"
                  className="inline-flex items-center justify-center rounded-lg bg-emerald-500 px-3 text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </form>
            ) : (
              <p className="inline-flex items-center justify-center gap-1 text-xs text-indigo-200">
                <Eye className="h-3.5 w-3.5" /> Đang xem trực tiếp
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Bảng điểm qua từng vòng — hiển thị công khai cho tất cả mọi người */}
      {turnHistory.length > 0 && (
        <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-indigo-200">
              <Trophy className="h-3.5 w-3.5 text-amber-400" />
              Bảng điểm qua từng vòng ({turnHistory.length} lượt đã công bố)
            </h4>
            <span className="text-[11px] text-slate-400">
              🎨 Điểm người vẽ · +đ Điểm đoán đúng · Công khai cho cả phòng
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] text-slate-400">
                  <th className="py-2 pr-3 font-bold">Vòng</th>
                  <th className="py-2 pr-3 font-bold">Người vẽ</th>
                  <th className="py-2 pr-3 font-bold">Từ khóa</th>
                  {match.sides.map((s) => {
                    const isMe = Boolean(viewerId && s.playerId === viewerId);
                    return (
                      <th
                        key={s.sideNo}
                        className={`px-2 py-2 text-right font-bold ${
                          isMe ? 'bg-indigo-500/10 text-indigo-200' : 'text-slate-300'
                        }`}
                      >
                        <span className="block max-w-[110px] truncate ml-auto">
                          {s.displayName}
                          {isMe ? ' (Bạn)' : ''}
                        </span>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {turnHistory.map((t) => {
                  const tDrawer = match.sides.find((s) => s.sideNo === t.drawerSide);
                  return (
                    <tr key={t.turnIndex} className="hover:bg-slate-800/30">
                      <td className="whitespace-nowrap py-2 pr-3 font-mono font-bold text-slate-300">
                        V{t.roundNumber} · L{t.turnIndex + 1}
                      </td>
                      <td className="py-2 pr-3 text-slate-200">
                        <span className="block max-w-[120px] truncate font-semibold">
                          {tDrawer?.displayName ?? `#${t.drawerSide}`}
                        </span>
                      </td>
                      <td className="py-2 pr-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-emerald-300">{t.word}</span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              t.difficulty === 'easy'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : t.difficulty === 'medium'
                                  ? 'bg-amber-500/15 text-amber-300'
                                  : 'bg-rose-500/15 text-rose-300'
                            }`}
                          >
                            {DRAW_GUESS_DIFFICULTY_LABELS_VI[t.difficulty]}
                          </span>
                        </div>
                      </td>
                      {match.sides.map((s) => {
                        const isMe = Boolean(viewerId && s.playerId === viewerId);
                        const pts = t.pointsBySide[String(s.sideNo)] ?? 0;
                        const wasDrawer = s.sideNo === t.drawerSide;
                        return (
                          <td
                            key={s.sideNo}
                            className={`whitespace-nowrap px-2 py-2 text-right font-mono ${
                              isMe ? 'bg-indigo-500/10' : ''
                            }`}
                          >
                            <span
                              className={
                                pts > 0
                                  ? 'font-extrabold text-emerald-300'
                                  : 'font-medium text-slate-500'
                              }
                            >
                              {wasDrawer ? '🎨 ' : ''}
                              {pts > 0 ? `+${pts}đ` : '0đ'}
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-700 bg-slate-950/60 font-mono text-xs font-extrabold">
                  <td colSpan={3} className="py-2.5 pr-3 font-sans text-amber-300">
                    Tổng điểm hiện tại
                  </td>
                  {match.sides.map((s) => {
                    const isMe = Boolean(viewerId && s.playerId === viewerId);
                    const total = state.scores[String(s.sideNo)] ?? 0;
                    const rank = rankedSides.findIndex((r) => r.side.sideNo === s.sideNo) + 1;
                    return (
                      <td
                        key={s.sideNo}
                        className={`whitespace-nowrap px-2 py-2.5 text-right ${
                          isMe ? 'bg-indigo-500/15 text-amber-200' : 'text-amber-300'
                        }`}
                      >
                        {total}đ{' '}
                        <span className="ml-1 rounded bg-slate-800 px-1 py-0.5 text-[10px] text-slate-300">
                          #{rank}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}
    </div>
  );
});
