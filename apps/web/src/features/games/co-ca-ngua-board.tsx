'use client';

import {
  type CoCaNguaPublicState,
  HOME_START_PROGRESS,
  type MatchView,
  type SocketAck,
  toRingIndex,
} from '@thanhgaming/contracts';
import { Dices, Eye, Loader2, Sparkles, Trophy } from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { ApiClientError, submitMatchActionHttp } from '@/lib/api-client';

interface CoCaNguaBoardProps {
  readonly match: MatchView;
  readonly viewerId: string | null;
  readonly socket: Socket | null;
  readonly onMatchUpdated: (updated: MatchView) => void;
}

interface SideTheme {
  readonly label: string;
  readonly badgeBg: string;
  readonly badgeText: string;
  readonly ringBorder: string;
  readonly horseChip: string;
}

const SIDE_THEMES: Readonly<Record<number, SideTheme>> = {
  1: {
    label: 'Chuồng Đỏ',
    badgeBg: 'bg-rose-500/20',
    badgeText: 'text-rose-300',
    ringBorder: 'border-rose-500/50',
    horseChip: 'bg-rose-500 text-white',
  },
  2: {
    label: 'Chuồng Xanh Dương',
    badgeBg: 'bg-sky-500/20',
    badgeText: 'text-sky-300',
    ringBorder: 'border-sky-500/50',
    horseChip: 'bg-sky-500 text-slate-950',
  },
  3: {
    label: 'Chuồng Vàng',
    badgeBg: 'bg-amber-500/20',
    badgeText: 'text-amber-300',
    ringBorder: 'border-amber-500/50',
    horseChip: 'bg-amber-400 text-slate-950',
  },
  4: {
    label: 'Chuồng Xanh Lá',
    badgeBg: 'bg-emerald-500/20',
    badgeText: 'text-emerald-300',
    ringBorder: 'border-emerald-500/50',
    horseChip: 'bg-emerald-500 text-slate-950',
  },
};

const DICE_GLYPHS: Readonly<Record<number, string>> = {
  1: '⚀',
  2: '⚁',
  3: '⚂',
  4: '⚃',
  5: '⚄',
  6: '⚅',
};

/**
 * Maps ring index 0..27 clockwise around an 8x8 perimeter grid (row 0..7, col 0..7).
 * Top edge: (0,0)..(0,7) -> 0..7
 * Right edge: (1,7)..(7,7) -> 8..14
 * Bottom edge: (7,6)..(7,0) -> 15..21
 * Left edge: (6,0)..(1,0) -> 22..27
 */
function coordToRingIndex(row: number, col: number): number | null {
  if (row === 0) return col;
  if (col === 7) return 7 + row;
  if (row === 7) return 14 + (7 - col);
  if (col === 0) return 21 + (7 - row);
  return null;
}

const PERIMETER_CELLS = Array.from({ length: 64 }, (_, cellIdx) => {
  const row = Math.floor(cellIdx / 8);
  const col = cellIdx % 8;
  return {
    cellIdx,
    row,
    col,
    ringIdx: coordToRingIndex(row, col),
  };
});

export const CoCaNguaBoard = memo(function CoCaNguaBoard({
  match,
  viewerId,
  socket,
  onMatchUpdated,
}: CoCaNguaBoardProps) {
  const [isSending, setIsSending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const state = match.publicState as CoCaNguaPublicState | null;
  const mySide = viewerId ? (match.sides.find((s) => s.playerId === viewerId) ?? null) : null;
  const isMyTurn = Boolean(
    state &&
    match.status === 'in_progress' &&
    mySide !== null &&
    state.activeSide === mySide.sideNo,
  );

  const { horsesByRingCell, spawnGateOwner } = useMemo(() => {
    const byRing = new Map<
      number,
      { readonly sideNo: number; readonly tokenIndex: number; readonly clickable: boolean }[]
    >();
    const gates = new Map<number, number>();
    if (!state) {
      return { horsesByRingCell: byRing, spawnGateOwner: gates };
    }

    for (const pBoard of state.players) {
      gates.set(pBoard.startOffset, pBoard.sideNo);
      pBoard.horses.forEach((prog, tokenIdx) => {
        const ringIdx = toRingIndex(pBoard.startOffset, prog);
        if (ringIdx !== null) {
          const list = byRing.get(ringIdx) ?? [];
          list.push({
            sideNo: pBoard.sideNo,
            tokenIndex: tokenIdx,
            clickable:
              isMyTurn &&
              state.phase === 'need_move' &&
              mySide?.sideNo === pBoard.sideNo &&
              state.validTokens.includes(tokenIdx),
          });
          byRing.set(ringIdx, list);
        }
      });
    }
    return { horsesByRingCell: byRing, spawnGateOwner: gates };
  }, [isMyTurn, mySide?.sideNo, state]);

  if (!state) {
    return null;
  }

  const activeSideInfo = match.sides.find((s) => s.sideNo === state.activeSide);
  const winnerSideInfo = match.winnerSideNo
    ? match.sides.find((s) => s.sideNo === match.winnerSideNo)
    : null;

  const dispatchAction = async (action: Record<string, unknown>) => {
    if (!isMyTurn || isSending) return;
    setActionError(null);
    setIsSending(true);
    const idempotencyKey = crypto.randomUUID();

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
                reject(new Error(ack?.error.message ?? 'Thao tác chưa hợp lệ.'));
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
      setActionError(
        err instanceof ApiClientError || err instanceof Error
          ? err.message
          : 'Chưa gửi được nước đi, bạn thử lại nhé.',
      );
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="space-y-5 rounded-2xl border border-slate-800 bg-slate-950/80 p-4 sm:p-6">
      {/* Các chuồng người chơi (2 đến 4 người) */}
      <div className="grid gap-3 sm:grid-cols-2">
        {state.players.map((pBoard) => {
          const sideMeta = match.sides.find((s) => s.sideNo === pBoard.sideNo);
          const theme = SIDE_THEMES[pBoard.sideNo] ?? SIDE_THEMES[1]!;
          const isTurn = match.status === 'in_progress' && state.activeSide === pBoard.sideNo;
          const isSelf = mySide?.sideNo === pBoard.sideNo;
          const homeCount = pBoard.horses.filter((h) => h >= HOME_START_PROGRESS).length;

          return (
            <div
              key={pBoard.sideNo}
              className={`rounded-xl border p-3.5 transition ${
                isTurn
                  ? `${theme.ringBorder} bg-slate-900 shadow-sm`
                  : 'border-slate-800 bg-slate-900/50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded-lg px-2 py-0.5 text-xs font-extrabold ${theme.badgeBg} ${theme.badgeText}`}
                  >
                    {theme.label}
                  </span>
                  <span className="text-sm font-bold text-white">
                    {sideMeta?.displayName ?? `Người chơi ${pBoard.sideNo}`}
                  </span>
                  {isSelf && (
                    <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-bold text-indigo-300">
                      Bạn
                    </span>
                  )}
                </div>
                <span className="text-xs font-bold text-amber-300">
                  Về đích: {homeCount}/{state.horsesPerPlayer}
                </span>
              </div>

              {/* Danh sách ngựa của người chơi — bấm trực tiếp vào ngựa sáng đèn để xuất chuồng / đi! */}
              <div className="mt-3 flex flex-wrap gap-2">
                {pBoard.horses.map((prog, tokenIdx) => {
                  const canMoveThis =
                    isMyTurn &&
                    state.phase === 'need_move' &&
                    isSelf &&
                    state.validTokens.includes(tokenIdx);

                  const statusText =
                    prog === -1
                      ? 'Trong chuồng'
                      : prog >= HOME_START_PROGRESS
                        ? 'Đã về đích 🏆'
                        : `Ô đường đua +${prog}`;

                  return (
                    <button
                      key={tokenIdx}
                      type="button"
                      disabled={!canMoveThis || isSending}
                      onClick={() =>
                        void dispatchAction({ type: 'move_token', tokenIndex: tokenIdx })
                      }
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                        canMoveThis
                          ? 'animate-pulse border-emerald-300 bg-emerald-500 text-slate-950 shadow-md hover:bg-emerald-400'
                          : prog >= HOME_START_PROGRESS
                            ? 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                            : 'border-slate-700/80 bg-slate-950 text-slate-300'
                      } disabled:cursor-default`}
                    >
                      <span>🐴 Ngựa #{tokenIdx + 1}:</span>
                      <span>{statusText}</span>
                      {canMoveThis && <span className="underline">Đi ngay!</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Thanh thông báo diễn biến & Xúc xắc trung tâm */}
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-indigo-500/30 bg-indigo-950/25 p-4 text-center">
        {match.status === 'completed' ? (
          <div className="inline-flex items-center gap-2 rounded-full bg-amber-500/20 px-5 py-2 text-sm font-extrabold text-amber-200">
            <Trophy className="h-5 w-5 text-amber-400" />
            <span>
              Chiến thắng: {winnerSideInfo?.displayName ?? `Người chơi ${match.winnerSideNo}`}!
            </span>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-center gap-3">
              {state.lastDice !== null && (
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/15 px-3.5 py-1.5 text-base font-extrabold text-amber-200">
                  <span className="text-2xl leading-none">
                    {DICE_GLYPHS[state.lastDice] ?? '🎲'}
                  </span>
                  <span>{state.lastDice} điểm</span>
                </span>
              )}

              {isMyTurn ? (
                state.phase === 'need_roll' ? (
                  <button
                    type="button"
                    disabled={isSending}
                    onClick={() => void dispatchAction({ type: 'roll_dice' })}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-6 py-2.5 text-sm font-extrabold text-slate-950 shadow-lg transition hover:bg-emerald-400 disabled:opacity-50"
                  >
                    {isSending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Dices className="h-5 w-5" />
                    )}
                    Đến lượt bạn — Tung Xúc Xắc!
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/20 px-4 py-2 text-xs font-extrabold text-emerald-200">
                    <Sparkles className="h-4 w-4 text-emerald-400" />
                    Hãy bấm vào chú ngựa đang sáng màu xanh ở trên (hoặc trên đường đua) để đi!
                  </span>
                )
              ) : mySide ? (
                <span className="text-xs font-semibold text-slate-300">
                  Đang tới lượt{' '}
                  <strong className="text-white">
                    {activeSideInfo?.displayName ?? `Người chơi ${state.activeSide}`}
                  </strong>{' '}
                  {state.phase === 'need_roll' ? 'tung xúc xắc...' : 'chọn ngựa di chuyển...'}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/20 px-3.5 py-1 text-xs font-semibold text-indigo-200">
                  <Eye className="h-3.5 w-3.5 text-indigo-300" />
                  Đang ngồi xem trực tiếp · Tới lượt{' '}
                  {activeSideInfo?.displayName ?? `Người chơi ${state.activeSide}`}
                </span>
              )}
            </div>

            <p className="text-xs font-medium text-indigo-200/90">{state.lastEventText}</p>
          </>
        )}

        {actionError && <p className="text-xs font-semibold text-rose-300">{actionError}</p>}
      </div>

      {/* Sơ đồ đường đua 28 ô trực quan */}
      <div className="mx-auto max-w-[440px]">
        <div className="grid grid-cols-8 gap-1 rounded-2xl border border-slate-800 bg-slate-900/70 p-2">
          {PERIMETER_CELLS.map(({ cellIdx, row: r, col: c, ringIdx }) => {
            if (ringIdx === null) {
              if (r === 3 && c === 3) {
                return (
                  <div
                    key={cellIdx}
                    className="col-span-2 row-span-2 flex flex-col items-center justify-center rounded-xl border border-slate-800/60 bg-slate-950/60 p-1 text-center"
                  >
                    <span className="text-lg">🐎</span>
                    <span className="text-[10px] font-bold text-slate-400">Đường đua</span>
                  </div>
                );
              }
              if ((r === 3 || r === 4) && (c === 3 || c === 4)) {
                return null;
              }
              return <div key={cellIdx} className="aspect-square" />;
            }

            const gateSide = spawnGateOwner.get(ringIdx);
            const gateTheme = gateSide ? SIDE_THEMES[gateSide] : null;
            const occupants = horsesByRingCell.get(ringIdx) ?? [];
            const firstOcc = occupants[0];

            return (
              <button
                key={cellIdx}
                type="button"
                disabled={!firstOcc?.clickable || isSending}
                onClick={() =>
                  firstOcc?.clickable &&
                  void dispatchAction({ type: 'move_token', tokenIndex: firstOcc.tokenIndex })
                }
                title={`Ô đường đua #${ringIdx + 1}`}
                className={`relative flex aspect-square flex-col items-center justify-center rounded-lg border text-[10px] font-bold transition ${
                  firstOcc?.clickable
                    ? 'animate-bounce border-emerald-300 bg-emerald-500/30 ring-2 ring-emerald-400'
                    : gateTheme
                      ? `${gateTheme.ringBorder} ${gateTheme.badgeBg}`
                      : 'border-slate-800 bg-slate-950/90'
                } disabled:cursor-default`}
              >
                {firstOcc ? (
                  <span
                    className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-extrabold shadow ${
                      (SIDE_THEMES[firstOcc.sideNo] ?? SIDE_THEMES[1]!).horseChip
                    }`}
                  >
                    🐴{firstOcc.tokenIndex + 1}
                  </span>
                ) : (
                  <span className="text-[9px] text-slate-500">
                    {gateSide ? 'Xuất' : ringIdx + 1}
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
