'use client';

import type {
  MatchView,
  UnoCard,
  UnoPlayColor,
  UnoPrivateView,
  UnoPublicState,
} from '@thanhgaming/contracts';
import {
  ArrowLeftRight,
  Ban,
  Palette,
  RotateCcw,
  RotateCw,
  Eye,
  Loader2,
  Trophy,
} from 'lucide-react';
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
  red: 'bg-rose-600 text-white',
  yellow: 'bg-amber-400 text-slate-900',
  green: 'bg-emerald-700 text-white',
  blue: 'bg-sky-700 text-white',
  wild: 'bg-gradient-to-br from-rose-500 via-amber-400 to-sky-500 text-white',
};

const COLOR_LABEL_VI: Readonly<Record<UnoPlayColor, string>> = {
  red: 'Đỏ',
  yellow: 'Vàng',
  green: 'Xanh lá',
  blue: 'Xanh biển',
};

const COLORS: readonly UnoPlayColor[] = ['red', 'yellow', 'green', 'blue'];

function cardName(card: UnoCard) {
  const kind = {
    number: String(card.value),
    skip: 'Cấm lượt',
    reverse: 'Đảo chiều',
    draw_two: 'Rút hai',
    wild: 'Đổi màu',
    wild_draw_four: 'Đổi màu và rút bốn',
  }[card.kind];
  return card.color === 'wild' ? kind : kind + ' · ' + COLOR_LABEL_VI[card.color];
}

function CardFace({ card, size = 'md' }: { readonly card: UnoCard; readonly size?: 'md' | 'lg' }) {
  const Symbol =
    card.kind === 'skip'
      ? Ban
      : card.kind === 'reverse'
        ? ArrowLeftRight
        : card.kind === 'wild'
          ? Palette
          : null;
  return (
    <span
      title={cardName(card)}
      aria-label={cardName(card)}
      role="img"
      className={`relative inline-flex items-center justify-center overflow-hidden rounded-xl border-2 border-white/80 font-black shadow-md ${COLOR_CLASS[card.color]} ${size === 'lg' ? 'h-24 w-16 text-2xl' : 'h-[72px] w-[50px] text-xl sm:h-20 sm:w-14'}`}
    >
      <span
        aria-hidden
        className="absolute h-[90%] w-[76%] rotate-[26deg] rounded-[50%] border border-white/50 bg-black/15"
      />
      <span className="relative">
        {Symbol ? (
          <Symbol className="size-6" strokeWidth={3} />
        ) : card.kind === 'number' ? (
          card.value
        ) : card.kind === 'draw_two' ? (
          '+2'
        ) : (
          '+4'
        )}
      </span>
      <span className="absolute bottom-0.5 text-[9px] font-bold leading-tight">
        {card.color === 'wild' ? 'Đổi màu' : COLOR_LABEL_VI[card.color]}
      </span>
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
  const priv = match.myPrivateState as unknown as UnoPrivateView | null;

  if (!state) return null;

  const isMyTurn =
    match.status === 'in_progress' && mySide !== null && state.activeSide === mySide.sideNo;
  const activeColorPick =
    isMyTurn && colorPickFor && priv?.playableCardIds.includes(colorPickFor) ? colorPickFor : null;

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
    <div className="space-y-3 rounded-2xl bg-slate-950/80 p-2 sm:p-5">
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
        {state.players.map((p) => {
          const side = match.sides.find((s) => s.sideNo === p.sideNo);
          const active = match.status === 'in_progress' && state.activeSide === p.sideNo;
          return (
            <div
              key={p.sideNo}
              className={`rounded-xl border p-2 text-xs ${
                active ? 'border-emerald-400 bg-emerald-500/10' : 'border-slate-800 bg-slate-900/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate font-bold text-white">
                  {side?.displayName ?? `Ghế ${p.sideNo}`}
                  {side?.isBot ? ' · Máy' : ''}
                  {mySide?.sideNo === p.sideNo ? ' (Bạn)' : ''}
                </span>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 font-extrabold ${
                    p.hasUno
                      ? 'animate-pulse bg-rose-600 text-white'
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

      <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
        <span className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1 font-bold text-slate-200">
          {state.direction === 1 ? (
            <>
              <RotateCw className="inline size-3.5" /> Thuận chiều
            </>
          ) : (
            <>
              <RotateCcw className="inline size-3.5" /> Ngược chiều
            </>
          )}
        </span>
        <span className="text-slate-300">
          {state.allowDrawStacking ? 'Có cộng dồn' : 'Không cộng dồn'}
        </span>
        {state.pendingDrawCount > 0 && (
          <span className="animate-pulse rounded-full border border-rose-400/60 bg-rose-500/20 px-3 py-1 font-extrabold text-rose-200">
            Đang cộng dồn +{state.pendingDrawCount}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-4">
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

      <p role="status" className="text-center text-xs leading-relaxed font-medium text-indigo-200">
        {state.lastEventText.replace(
          /Ghế #(\d+)/g,
          (label, seat: string) =>
            match.sides.find((s) => s.sideNo === Number(seat))?.displayName ?? label,
        )}
      </p>

      {match.status === 'completed' ? (
        <div className="flex items-center justify-center gap-2 rounded-full bg-amber-500/20 px-5 py-2 text-sm font-extrabold text-amber-200">
          <Trophy className="h-5 w-5 text-amber-400" />
          {winner ? `${winner.displayName} đã thắng!` : 'Ván đấu đã kết thúc'}
        </div>
      ) : isMyTurn ? (
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <span className="text-xs text-emerald-200 font-semibold">
            {!priv
              ? 'Đang lấy bài…'
              : state.phase === 'drew_playable'
                ? 'Đánh lá vừa rút hoặc giữ lại'
                : priv.playableCardIds.length
                  ? 'Lượt bạn · Chọn lá sáng'
                  : 'Chưa có lá phù hợp'}
          </span>
          {isSending && <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />}
          {state.phase === 'drew_playable' ? (
            <button
              type="button"
              disabled={isSending}
              onClick={() => void send({ type: 'pass_turn' })}
              className="min-h-11 rounded-xl bg-slate-700 px-4 py-2 text-xs font-bold text-white hover:bg-slate-600 disabled:opacity-50"
            >
              Giữ và qua lượt
            </button>
          ) : (
            <button
              type="button"
              disabled={isSending}
              onClick={() => void send({ type: 'draw_card' })}
              className="min-h-11 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              {state.pendingDrawCount > 0 ? `Rút ${state.pendingDrawCount} lá phạt` : 'Rút bài'}
            </button>
          )}
        </div>
      ) : mySide ? (
        <p className="text-center text-xs text-slate-400">
          Đến lượt{' '}
          {match.sides.find((s) => s.sideNo === state.activeSide)?.displayName ?? 'đối thủ'}
        </p>
      ) : (
        <p className="inline-flex w-full items-center justify-center gap-1.5 text-xs text-indigo-200">
          <Eye className="h-3.5 w-3.5" /> Đang xem trực tiếp
        </p>
      )}

      {error && (
        <p role="alert" className="text-center text-xs font-semibold text-rose-300">
          {error}
        </p>
      )}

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
        <div className="flex flex-wrap justify-center gap-1.5 pt-2">
          {priv.myHand.map((card) => {
            const playable = isMyTurn && priv.playableCardIds.includes(card.id);
            const selected = activeColorPick === card.id;
            return (
              <button
                key={card.id}
                aria-label={cardName(card)}
                aria-pressed={selected}
                type="button"
                disabled={!playable || isSending}
                onClick={() => playCard(card)}
                className={`transition ${
                  selected
                    ? '-translate-y-3 ring-2 ring-amber-300 rounded-xl'
                    : playable
                      ? '-translate-y-1 hover:-translate-y-2 rounded-xl ring-2 ring-emerald-300'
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
