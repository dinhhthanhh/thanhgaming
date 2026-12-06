'use client';

import type { CaroPublicState, MatchView, SocketAck } from '@thanhgaming/contracts';
import { Eye, Loader2, Swords, Trophy } from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { ApiClientError, submitMatchActionHttp } from '@/lib/api-client';

interface CaroBoardProps {
  readonly match: MatchView;
  readonly viewerId: string | null;
  readonly socket: Socket | null;
  readonly onMatchUpdated: (updated: MatchView) => void;
}

export const CaroBoard = memo(function CaroBoard({
  match,
  viewerId,
  socket,
  onMatchUpdated,
}: CaroBoardProps) {
  const [isSending, setIsSending] = useState(false);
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

  const handleCellClick = async (row: number, col: number) => {
    if (!isMyTurn || isSending) {
      return;
    }
    const idx = row * state.boardSize + col;
    if (state.cells[idx] !== 0) {
      return;
    }

    setMoveError(null);
    setIsSending(true);
    const idempotencyKey = crypto.randomUUID();
    const action = { type: 'place_mark', row, col };

    try {
      if (socket?.connected) {
        const updated = await new Promise<MatchView>((resolve, reject) => {
          socket.emit(
            'match:action',
            {
              matchId: match.matchId,
              idempotencyKey,
              expectedStateVersion: match.stateVersion,
              action,
            },
            (ack?: SocketAck<MatchView>) => {
              if (ack?.ok) {
                resolve(ack.data);
              } else {
                reject(new Error(ack?.error.message ?? 'Nước đi chưa hợp lệ.'));
              }
            },
          );
        });
        onMatchUpdated(updated);
      } else {
        const updated = await submitMatchActionHttp(match.matchId, {
          idempotencyKey,
          expectedStateVersion: match.stateVersion,
          action,
        });
        onMatchUpdated(updated);
      }
    } catch (err) {
      setMoveError(
        err instanceof ApiClientError || err instanceof Error
          ? err.message
          : 'Không thể gửi nước đi, vui lòng thử lại.',
      );
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-950/80 p-4 sm:p-6">
      {/* Bảng đối đầu 2 bên */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/80 px-4 py-3">
        <div
          className={`flex items-center gap-2 text-sm font-bold ${
            state.activeSide === 1 && match.status === 'in_progress'
              ? 'text-cyan-300'
              : 'text-slate-300'
          }`}
        >
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-cyan-500/20 font-extrabold text-cyan-300 ring-1 ring-cyan-400/40">
            X
          </span>
          <span>{side1?.displayName ?? 'Người chơi 1'}</span>
          {match.winnerSideNo === 1 && <Trophy className="h-4 w-4 text-amber-400" />}
        </div>

        <Swords className="h-4 w-4 text-slate-500" />

        <div
          className={`flex items-center gap-2 text-sm font-bold ${
            state.activeSide === 2 && match.status === 'in_progress'
              ? 'text-rose-300'
              : 'text-slate-300'
          }`}
        >
          {match.winnerSideNo === 2 && <Trophy className="h-4 w-4 text-amber-400" />}
          <span>{side2?.displayName ?? 'Người chơi 2'}</span>
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-rose-500/20 font-extrabold text-rose-300 ring-1 ring-rose-400/40">
            O
          </span>
        </div>
      </div>

      {/* Trạng thái lượt chơi */}
      <div className="text-center text-xs font-semibold">
        {match.status === 'completed' ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/20 px-4 py-1.5 text-sm font-bold text-amber-200">
            <Trophy className="h-4 w-4 text-amber-400" />
            Chiến thắng: {match.winnerSideNo === 1 ? side1?.displayName : side2?.displayName}!
          </span>
        ) : isMyTurn ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-4 py-1.5 text-emerald-200">
            {isSending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Đến lượt bạn ({mySide?.sideNo === 1 ? 'Quân X' : 'Quân O'}) — Chạm vào ô trống để đánh!
          </span>
        ) : mySide ? (
          <span className="text-slate-400">
            Đang chờ đối thủ đi nước thứ #{state.moveCount + 1}...
          </span>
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

      {/* Bàn cờ 15x15 */}
      <div className="mx-auto max-w-[520px] overflow-x-auto">
        <div
          className="grid gap-[2px] rounded-xl bg-slate-800 p-[2px]"
          style={{
            gridTemplateColumns: `repeat(${state.boardSize}, minmax(20px, 1fr))`,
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
                aria-label={`Ô hàng ${r + 1} cột ${c + 1}`}
                className={`flex aspect-square items-center justify-center text-xs font-extrabold transition sm:text-sm ${
                  isWinCell
                    ? 'bg-amber-500/30 ring-1 ring-amber-400'
                    : isLast
                      ? 'bg-indigo-950'
                      : 'bg-[#0e1526] hover:bg-slate-900'
                } disabled:cursor-default`}
              >
                {cell === 1 && <span className="text-cyan-300">X</span>}
                {cell === 2 && <span className="text-rose-400">O</span>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
});
