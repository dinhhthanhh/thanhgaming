'use client';

import type { CaroPublicState, MatchView } from '@thanhgaming/contracts';
import { Circle, Eye, Loader2, Swords, Trophy, X, ZoomIn, ZoomOut } from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { TurnCountdownPill } from '@/features/games/turn-countdown-pill';
import { dispatchMatchAction } from '@/lib/match-action';
import { playMoveSound } from '@/lib/sound-effects';

interface CaroBoardProps {
  readonly match: MatchView;
  readonly viewerId: string | null;
  readonly socket: Socket | null;
  readonly onMatchUpdated: (updated: MatchView) => void;
  readonly onRequestResync?: () => void;
}

export const CaroBoard = memo(function CaroBoard({
  match,
  viewerId,
  socket,
  onMatchUpdated,
  onRequestResync,
}: CaroBoardProps) {
  const [zoom, setZoom] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [pendingCell, setPendingCell] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);

  const state = match.publicState as CaroPublicState | null;
  const winningSet = useMemo(
    () => new Set((state?.winningLine ?? []).map((pt) => `${pt.row}:${pt.col}`)),
    [state?.winningLine],
  );

  if (!state) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-6 text-center text-sm text-slate-400">
        Bàn đấu này được miễn đấu (BYE) — người chơi đi thẳng vào vòng tiếp theo.
      </div>
    );
  }

  const side1 = match.sides.find((s) => s.sideNo === 1);
  const side2 = match.sides.find((s) => s.sideNo === 2);
  const mySide = viewerId ? (match.sides.find((s) => s.playerId === viewerId) ?? null) : null;
  const isMyTurn =
    match.status === 'in_progress' && mySide !== null && state.activeSide === mySide.sideNo;
  const isDraw = match.status === 'completed' && match.outcome === 'draw';

  const handleCellClick = async (row: number, col: number) => {
    if (!isMyTurn || isSending) return;
    if (state.cells[row * state.boardSize + col] !== 0) return;

    setMoveError(null);
    setPendingCell(`${row}:${col}`);
    setIsSending(true);
    playMoveSound();

    try {
      const updated = await dispatchMatchAction({
        matchId: match.matchId,
        expectedStateVersion: match.stateVersion,
        action: { type: 'place_mark', row, col },
        socket,
        onRequestResync,
      });
      onMatchUpdated(updated);
    } catch (err) {
      setMoveError(err instanceof Error ? err.message : 'Không thể gửi nước đi, vui lòng thử lại.');
    } finally {
      setPendingCell(null);
      setIsSending(false);
    }
  };

  return (
    <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-950/80 p-1.5 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/80 px-2 py-2">
        <div
          className={`flex min-w-0 flex-1 items-center gap-1.5 text-xs sm:text-sm font-bold ${
            state.activeSide === 1 && match.status === 'in_progress'
              ? 'text-cyan-300'
              : 'text-slate-300'
          }`}
        >
          <span className="inline-flex shrink-0 h-7 w-7 items-center justify-center rounded-lg bg-cyan-500/20 font-extrabold text-cyan-300 ring-1 ring-cyan-400/40">
            X
          </span>
          <span className="truncate">
            {side1?.displayName ?? 'Người chơi 1'}
            {side1?.isBot ? ' · Máy' : ''}
          </span>
          {match.winnerSideNo === 1 && <Trophy className="h-4 w-4 text-amber-400" />}
        </div>

        <div className="flex items-center gap-2">
          <Swords className="hidden h-4 w-4 text-slate-500 sm:block" />
          {match.status === 'in_progress' && (
            <TurnCountdownPill deadlineAt={match.turnDeadlineAt} />
          )}
        </div>

        <div
          className={`flex min-w-0 flex-1 items-center gap-1.5 text-xs sm:text-sm font-bold ${
            state.activeSide === 2 && match.status === 'in_progress'
              ? 'text-rose-300'
              : 'text-slate-300'
          }`}
        >
          {match.winnerSideNo === 2 && <Trophy className="h-4 w-4 text-amber-400" />}
          <span className="ml-auto truncate">
            {side2?.displayName ?? 'Người chơi 2'}
            {side2?.isBot ? ' · Máy' : ''}
          </span>
          <span className="inline-flex shrink-0 h-7 w-7 items-center justify-center rounded-lg bg-rose-500/20 font-extrabold text-rose-300 ring-1 ring-rose-400/40">
            O
          </span>
        </div>
      </div>

      <div className="text-center text-xs font-semibold">
        {isDraw ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-700/60 px-4 py-1.5 text-sm font-bold text-slate-100">
            Ván hòa. Hai bạn ngang tài!
          </span>
        ) : match.status === 'completed' ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/20 px-4 py-1.5 text-sm font-bold text-amber-200">
            <Trophy className="h-4 w-4 text-amber-400" />
            Chiến thắng: {match.winnerSideNo === 1 ? side1?.displayName : side2?.displayName}!
          </span>
        ) : isMyTurn ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-4 py-1.5 text-emerald-200">
            {isSending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Lượt bạn ({mySide?.sideNo === 1 ? 'X' : 'O'}) · Chạm ô trống để đi
          </span>
        ) : mySide ? (
          <span className="text-slate-400">Chờ đối thủ đi nước thứ {state.moveCount + 1}…</span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/15 px-3.5 py-1 text-indigo-200">
            <Eye className="h-3.5 w-3.5 text-indigo-300" />
            Đang xem trực tiếp · Nước #{state.moveCount} · Tới lượt{' '}
            {state.activeSide === 1
              ? `${side1?.displayName ?? 'Người chơi 1'} (X)`
              : `${side2?.displayName ?? 'Người chơi 2'} (O)`}
          </span>
        )}
      </div>

      {moveError && <p className="text-center text-xs font-medium text-rose-300">{moveError}</p>}

      <div className="mx-auto flex max-w-[560px] items-center justify-between gap-2 text-xs text-slate-300">
        <span>
          Nối <strong className="text-white">{state.winLength} quân</strong> liên tiếp để thắng
        </span>
        <button
          type="button"
          aria-pressed={zoom}
          onClick={() => setZoom((v) => !v)}
          className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-xl bg-slate-800 px-3 text-indigo-200 sm:hidden"
        >
          {zoom ? <ZoomOut className="size-4" /> : <ZoomIn className="size-4" />}
          {zoom ? 'Thu nhỏ' : 'Phóng to'}
        </button>
      </div>
      <div className="mx-auto max-h-[70svh] max-w-[560px] overflow-auto sm:max-h-none sm:max-w-[clamp(350px,calc(100svh-390px),560px)]">
        <div
          className="mx-auto grid w-full gap-px overflow-hidden rounded-lg bg-slate-700 p-px sm:!min-w-0"
          style={{
            gridTemplateColumns: `repeat(${state.boardSize}, minmax(0, 1fr))`,
            minWidth: zoom ? state.boardSize * 38 : 0,
          }}
        >
          {state.cells.map((cell, idx) => {
            const r = Math.floor(idx / state.boardSize);
            const c = idx % state.boardSize;
            const isLast = state.lastMove?.row === r && state.lastMove?.col === c;
            const isWinCell = winningSet.has(`${r}:${c}`);

            return (
              <button
                key={idx}
                type="button"
                disabled={!isMyTurn || cell !== 0 || isSending}
                onClick={() => void handleCellClick(r, c)}
                aria-label={`Ô hàng ${r + 1} cột ${c + 1}${cell === 1 ? ', X' : cell === 2 ? ', O' : ''}`}
                className={`flex min-w-0 aspect-square items-center justify-center text-xs font-extrabold transition sm:text-sm ${
                  isWinCell
                    ? 'bg-amber-500/30 ring-1 ring-amber-400'
                    : isLast
                      ? 'bg-indigo-500/35 ring-1 ring-inset ring-indigo-300'
                      : 'bg-[#0e1526] hover:bg-slate-900'
                } disabled:cursor-default`}
              >
                {cell === 1 && <X className="size-[84%] text-cyan-300" strokeWidth={3.5} />}
                {cell === 2 && <Circle className="size-[76%] text-rose-400" strokeWidth={3} />}
                {cell === 0 && pendingCell === `${r}:${c}` && (
                  <span
                    className={`animate-pulse opacity-60 ${
                      mySide?.sideNo === 1 ? 'text-cyan-300' : 'text-rose-400'
                    }`}
                  >
                    {mySide?.sideNo === 1 ? 'X' : 'O'}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
});
