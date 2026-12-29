'use client';

import type { MatchView, UnoCard, UnoPlayColor, UnoPublicState } from '@thanhgaming/contracts';
import { Eye, Loader2, Trophy } from 'lucide-react';
import { memo, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { TurnCountdownPill } from '@/features/games/turn-countdown-pill';
import { dispatchMatchAction } from '@/lib/match-action';
import { playCardSound } from '@/lib/sound-effects';

interface UnoBoardProps {
  readonly match: MatchView;
  readonly viewerId: string | null;
  readonly socket: Socket | null;
  readonly onMatchUpdated: (updated: MatchView) => void;
  readonly onRequestResync?: () => void;
}

const COLOR_CLASS: Readonly<Record<string, string>> = {
  red: 'bg-rose-500 text-white',
  yellow: 'bg-amber-400 text-slate-900',
  green: 'bg-emerald-500 text-white',
  blue: 'bg-sky-500 text-white',
  wild: 'bg-gradient-to-br from-rose-500 via-amber-400 to-sky-500 text-white',
};

const COLOR_LABEL_VI: Readonly<Record<UnoPlayColor, string>> = {
  red: 'Đỏ',
  yellow: 'Vàng',
  green: 'Xanh Lá',
  blue: 'Xanh Dương',
};

const COLORS: readonly UnoPlayColor[] = ['red', 'yellow', 'green', 'blue'];

function cardLabel(c: UnoCard): string {
  switch (c.kind) {
    case 'number':
      return String(c.value);
    case 'skip':
      return '⊘';
    case 'reverse':
      return '⇄';
    case 'draw_two':
      return '+2';
    case 'wild':
      return '★';
    default:
      return '+4';
  }
}

function CardFace({ card, size = 'md' }: { readonly card: UnoCard; readonly size?: 'md' | 'lg' }) {
  return (
    <span
      className={`inline-flex items-center justify-center rounded-xl border-2 border-white/70 font-extrabold shadow ${
        COLOR_CLASS[card.color] ?? ''
      } ${size === 'lg' ? 'h-24 w-16 text-2xl' : 'h-20 w-14 text-xl'}`}
    >
      {cardLabel(card)}
    </span>
  );
}

export const UnoBoard = memo(function UnoBoard({
  match,
  viewerId,
  socket,
  onMatchUpdated,
  onRequestResync,
}: UnoBoardProps) {
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [colorPickFor, setColorPickFor] = useState<string | null>(null);

  const state = match.publicState as UnoPublicState | null;
  const mySide = viewerId ? (match.sides.find((s) => s.playerId === viewerId) ?? null) : null;
  const priv = match.myPrivateState as {
    myHand: UnoCard[];
    playableCardIds: string[];
  } | null;

  if (!state) return null;

  const isMyTurn =
    match.status === 'in_progress' && mySide !== null && state.activeSide === mySide.sideNo;
  const activeColorPick =
    isMyTurn && priv?.myHand.some((c) => c.id === colorPickFor) ? colorPickFor : null;

  const send = async (action: Record<string, unknown>) => {
    if (isSending) return;
    setError(null);
    setColorPickFor(null);
    setIsSending(true);
    playCardSound();
    try {
      const updated = await dispatchMatchAction({
        matchId: match.matchId,
        expectedStateVersion: match.stateVersion,
        action,
        socket,
        onRequestResync,
      });
      onMatchUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không gửi được nước đi.');
    } finally {
      setIsSending(false);
    }
  };

  const playCard = (card: UnoCard) => {
    if (!isMyTurn || !priv?.playableCardIds.includes(card.id)) return;
    if (card.color === 'wild') {
      setColorPickFor((curr) => (curr === card.id ? null : card.id));
      return;
    }
    void send({ type: 'play_card', cardId: card.id });
  };

  const winner = match.winnerSideNo
    ? match.sides.find((s) => s.sideNo === match.winnerSideNo)
    : null;

  return (
    <div className="space-y-5 rounded-2xl border border-slate-800 bg-slate-950/80 p-4 sm:p-6">
      <div className="grid gap-2 sm:grid-cols-3">
        {state.players.map((p) => {
          const side = match.sides.find((s) => s.sideNo === p.sideNo);
          const active = match.status === 'in_progress' && state.activeSide === p.sideNo;
          return (
            <div
              key={p.sideNo}
              className={`rounded-xl border p-3 text-xs ${
                active ? 'border-emerald-400 bg-emerald-500/10' : 'border-slate-800 bg-slate-900/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-white">
                  {side?.displayName ?? `Ghế ${p.sideNo}`}
                  {side?.isBot ? ' 🤖' : ''}
                  {mySide?.sideNo === p.sideNo ? ' (Bạn)' : ''}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 font-extrabold ${
                    p.hasUno
                      ? 'animate-pulse bg-rose-500 text-white'
                      : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {p.hasUno ? 'UNO!' : `${p.handCount} lá`}
                </span>
              </div>
              {active && (
                <div className="mt-1">
                  <TurnCountdownPill
                    deadlineAt={match.turnDeadlineAt}
                    className="font-mono text-[11px] font-bold text-amber-300"
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Direction & active penalty indicator visible to everyone */}
      <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
        <span className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1 font-bold text-slate-200">
          {state.direction === 1 ? '↻ Chiều kim đồng hồ' : '↺ Ngược chiều kim đồng hồ'}
        </span>
        {state.pendingDrawCount > 0 && (
          <span className="animate-pulse rounded-full border border-rose-400/60 bg-rose-500/20 px-3 py-1 font-extrabold text-rose-200">
            🔥 Đang chồng +{state.pendingDrawCount} lá phạt!
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-6">
        <div className="text-center text-xs text-slate-400">
          <span className="inline-flex h-24 w-16 items-center justify-center rounded-xl border-2 border-slate-600 bg-slate-800 text-lg font-extrabold text-white">
            {state.drawPileCount}
          </span>
          <p className="mt-1">Chồng bài rút</p>
        </div>
        <div className="text-center text-xs text-slate-400">
          <CardFace card={state.topDiscard} size="lg" />
          <p className="mt-1">
            Màu hiện tại:{' '}
            <span className={`rounded px-1.5 py-0.5 font-bold ${COLOR_CLASS[state.currentColor]}`}>
              {COLOR_LABEL_VI[state.currentColor]}
            </span>
          </p>
        </div>
      </div>

      <p className="text-center text-xs font-medium text-indigo-200/90">{state.lastEventText}</p>

      {match.status === 'completed' ? (
        <div className="flex items-center justify-center gap-2 rounded-full bg-amber-500/20 px-5 py-2 text-sm font-extrabold text-amber-200">
          <Trophy className="h-5 w-5 text-amber-400" />
          Chiến thắng: {winner?.displayName ?? `Ghế ${match.winnerSideNo}`}!
        </div>
      ) : isMyTurn ? (
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          {isSending && <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />}
          {state.phase === 'drew_playable' ? (
            <button
              type="button"
              disabled={isSending}
              onClick={() => void send({ type: 'pass_turn' })}
              className="rounded-xl bg-slate-700 px-4 py-2 text-xs font-bold text-white hover:bg-slate-600 disabled:opacity-50"
            >
              Giữ bài &amp; Qua lượt
            </button>
          ) : (
            <button
              type="button"
              disabled={isSending}
              onClick={() => void send({ type: 'draw_card' })}
              className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              {state.pendingDrawCount > 0 ? `Rút ${state.pendingDrawCount} lá phạt` : 'Rút bài'}
            </button>
          )}
        </div>
      ) : mySide ? (
        <p className="text-center text-xs text-slate-400">Đang chờ người chơi khác...</p>
      ) : (
        <p className="inline-flex w-full items-center justify-center gap-1.5 text-xs text-indigo-200">
          <Eye className="h-3.5 w-3.5" /> Đang xem trực tiếp
        </p>
      )}

      {error && <p className="text-center text-xs font-semibold text-rose-300">{error}</p>}

      {activeColorPick && (
        <div className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900 p-3">
          <span className="text-xs font-semibold text-slate-300">Chọn màu đổi sang:</span>
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              disabled={isSending || !isMyTurn}
              onClick={() => {
                void send({ type: 'play_card', cardId: activeColorPick, chosenColor: c });
              }}
              className={`rounded-full border-2 border-white/70 px-3 py-1.5 text-xs font-extrabold shadow disabled:opacity-50 ${COLOR_CLASS[c]}`}
            >
              {COLOR_LABEL_VI[c]}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setColorPickFor(null)}
            className="rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
          >
            Hủy
          </button>
        </div>
      )}

      {priv && (
        <div className="flex flex-wrap justify-center gap-2">
          {priv.myHand.map((card) => {
            const playable = isMyTurn && priv.playableCardIds.includes(card.id);
            const selected = activeColorPick === card.id;
            return (
              <button
                key={card.id}
                type="button"
                disabled={!playable || isSending}
                onClick={() => playCard(card)}
                className={`transition ${
                  selected
                    ? '-translate-y-3 ring-2 ring-amber-300 rounded-xl'
                    : playable
                      ? '-translate-y-2 hover:-translate-y-3'
                      : 'opacity-60'
                } disabled:cursor-default`}
              >
                <CardFace card={card} />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
});
