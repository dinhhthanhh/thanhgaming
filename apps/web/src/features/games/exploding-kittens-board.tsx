'use client';

import type {
  EkCard,
  ExplodingKittensPrivateView,
  ExplodingKittensPublicState,
  MatchView,
} from '@thanhgaming/contracts';
import {
  Ban,
  Cat,
  Gift,
  PawPrint,
  Rainbow,
  Shuffle,
  SkipForward,
  Zap,
  Bomb,
  Eye,
  Loader2,
  Shield,
  Trophy,
} from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { TurnCountdownPill } from '@/features/games/turn-countdown-pill';
import { dispatchMatchAction } from '@/lib/match-action';
import { playBoomSound, playCardSound } from '@/lib/sound-effects';

interface EkBoardProps {
  readonly match: MatchView;
  readonly viewerId: string | null;
  readonly socket: Socket | null;
  readonly onMatchUpdated: (updated: MatchView) => void;
  readonly onRequestResync?: () => void;
}

type InsertPreset = 'top' | 'second' | 'middle' | 'bottom';

const CARD_ART = {
  exploding_kitten: [Bomb, 'Mèo nổ', 'text-rose-400'],
  defuse: [Shield, 'Gỡ bom', 'text-emerald-300'],
  attack: [Zap, 'Tấn công', 'text-amber-300'],
  skip: [SkipForward, 'Bỏ lượt', 'text-cyan-300'],
  shuffle: [Shuffle, 'Xào bài', 'text-violet-300'],
  see_the_future: [Eye, 'Nhìn trước', 'text-indigo-300'],
  favor: [Gift, 'Xin bài', 'text-pink-300'],
  cat_pair: [PawPrint, 'Cặp mèo', 'text-amber-300'],
  nope: [Ban, 'Không!', 'text-rose-400'],
  cat_taco: [Cat, 'Mèo Taco', 'text-amber-300'],
  cat_rainbow: [Rainbow, 'Mèo cầu vồng', 'text-fuchsia-300'],
  cat_beard: [Cat, 'Mèo râu', 'text-blue-300'],
  cat_melon: [Cat, 'Mèo dưa', 'text-lime-300'],
  cat_potato: [Cat, 'Mèo khoai', 'text-orange-300'],
} as const;

const UNPLAYABLE = new Set(['defuse', 'nope', 'exploding_kitten']);

function resolveInsertIndex(preset: InsertPreset, drawPileCount: number): number {
  if (preset === 'top') return 0;
  if (preset === 'second') return Math.min(1, drawPileCount);
  if (preset === 'middle') return Math.floor(drawPileCount / 2);
  return drawPileCount;
}

export const ExplodingKittensBoard = memo(function ExplodingKittensBoard({
  match,
  viewerId,
  socket,
  onMatchUpdated,
  onRequestResync,
}: EkBoardProps) {
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [insertPreset, setInsertPreset] = useState<InsertPreset>('top');
  const [selectedTargetSide, setSelectedTargetSide] = useState<number | null>(null);

  const state = match.publicState as ExplodingKittensPublicState | null;
  const mySide = viewerId ? (match.sides.find((s) => s.playerId === viewerId) ?? null) : null;
  const priv = match.myPrivateState as unknown as ExplodingKittensPrivateView | null;

  const aliveOpponents = useMemo(
    () => (state ? state.aliveSides.filter((s) => s !== mySide?.sideNo) : []),
    [mySide?.sideNo, state],
  );

  const kindCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of priv?.myHand ?? []) {
      map.set(c.kind, (map.get(c.kind) ?? 0) + 1);
    }
    return map;
  }, [priv?.myHand]);

  if (!state) return null;

  const iAmAlive = mySide !== null && state.aliveSides.includes(mySide.sideNo);
  const isMyTurn =
    match.status === 'in_progress' &&
    iAmAlive &&
    state.phase === 'turn_play' &&
    state.activeSide === mySide?.sideNo;
  const awaitingMyInsert =
    match.status === 'in_progress' &&
    state.phase === 'awaiting_defuse_insert' &&
    state.activeSide === mySide?.sideNo;
  const pending = state.phase === 'pending_nope' ? state.pendingAction : null;
  const bombPct =
    state.drawPileCount > 0
      ? Math.round((state.bombCountRemaining / state.drawPileCount) * 100)
      : 0;

  const effectiveTarget =
    selectedTargetSide !== null && aliveOpponents.includes(selectedTargetSide)
      ? selectedTargetSide
      : (aliveOpponents[0] ?? null);

  const mySideNo = mySide?.sideNo ?? null;
  const isEligibleForPendingReaction = Boolean(
    pending &&
    iAmAlive &&
    mySideNo !== null &&
    !(pending.nopeCount % 2 === 0 && pending.actorSide === mySideNo) &&
    pending.lastNopedBySide !== mySideNo,
  );
  const alreadyPassedPending = Boolean(
    pending && mySideNo !== null && pending.passedSides.includes(mySideNo),
  );

  const send = async (action: Record<string, unknown>) => {
    if (isSending) return;
    setError(null);
    setIsSending(true);
    if (action['type'] === 'play_nope') {
      playBoomSound();
    } else {
      playCardSound();
    }

    try {
      const updated = await dispatchMatchAction({
        matchId: match.matchId,
        expectedStateVersion: match.stateVersion,
        action,
        socket,
        onRequestResync,
      });
      if (action['type'] === 'insert_exploding_kitten') {
        setInsertPreset('top');
      }
      onMatchUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không gửi được thao tác.');
    } finally {
      setIsSending(false);
    }
  };

  const playCard = (card: EkCard) => {
    if (!isMyTurn || UNPLAYABLE.has(card.kind)) return;
    const isCat = card.kind.startsWith('cat_');
    if (isCat && (kindCounts.get(card.kind) ?? 0) < 2) {
      return;
    }
    const secondCard = isCat
      ? (priv?.myHand.find((c) => c.kind === card.kind && c.id !== card.id) ?? null)
      : null;
    void send({
      type: 'play_card',
      cardId: card.id,
      ...(secondCard ? { secondCardId: secondCard.id } : {}),
      ...(effectiveTarget !== null ? { targetSide: effectiveTarget } : {}),
    });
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
                !p.isAlive
                  ? 'border-rose-900 bg-rose-950/30 opacity-60'
                  : active
                    ? 'border-emerald-400 bg-emerald-500/10'
                    : 'border-slate-800 bg-slate-900/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate font-bold text-white">
                  {side?.displayName ?? `Ghế ${p.sideNo}`}
                  {side?.isBot ? ' · Máy' : ''}
                  {mySide?.sideNo === p.sideNo ? ' (Bạn)' : ''}
                </span>
                <span className="shrink-0 text-slate-300">
                  {p.isAlive ? `${p.handCount} lá` : 'Đã bị loại'}
                </span>
              </div>
              {active && (
                <div className="mt-1">
                  <TurnCountdownPill
                    deadlineAt={match.turnDeadlineAt}
                    suffix={state.turnsRemaining > 1 ? `· còn ${state.turnsRemaining} lượt` : ''}
                    className="font-mono text-[11px] font-bold text-amber-300"
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-3 text-center text-xs text-slate-400">
        <div>
          <span className="inline-flex h-16 w-12 items-center justify-center rounded-xl border-2 border-slate-600 bg-slate-800 text-lg font-extrabold text-white">
            {state.drawPileCount}
          </span>
          <p className="mt-1">Lá còn lại</p>
        </div>
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-rose-200">
          <Bomb className="mx-auto h-5 w-5" />
          <p className="mt-1 font-bold">Tỉ lệ bom {bombPct}%</p>
          <p>
            {state.bombCountRemaining} bom trong {state.drawPileCount} lá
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

      {match.status === 'completed' && (
        <div className="flex items-center justify-center gap-2 rounded-full bg-amber-500/20 px-5 py-2 text-sm font-extrabold text-amber-200">
          <Trophy className="h-5 w-5 text-amber-400" />
          {winner ? `${winner.displayName} đã thắng!` : 'Ván đấu đã kết thúc'}
        </div>
      )}

      {pending && match.status === 'in_progress' && (
        <div className="flex flex-wrap items-center justify-center gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-100">
          <Shield className="h-4 w-4" />
          <span>
            {match.sides.find((s) => s.sideNo === pending.actorSide)?.displayName ??
              `Ghế #${pending.actorSide}`}{' '}
            đang tung {CARD_ART[pending.actionKind][1]}
            {pending.nopeCount > 0 ? ` (đã bị Không ×${pending.nopeCount})` : ''}
          </span>
          <TurnCountdownPill
            deadlineAt={match.turnDeadlineAt}
            className="rounded-full bg-amber-500/25 px-2 py-0.5 font-mono text-[11px] font-extrabold text-amber-200"
          />
          {priv?.canPlayNope && (
            <button
              type="button"
              disabled={isSending}
              onClick={() => void send({ type: 'play_nope' })}
              className="min-h-10 rounded-lg bg-rose-500 px-3 py-1.5 font-extrabold text-white hover:bg-rose-400 disabled:opacity-50"
            >
              Chặn bằng lá Không!
            </button>
          )}
          {isEligibleForPendingReaction && (
            <button
              type="button"
              disabled={isSending || alreadyPassedPending}
              onClick={() => void send({ type: 'pass_nope' })}
              className="rounded-lg bg-slate-700 px-3 py-1.5 font-bold text-white hover:bg-slate-600 disabled:opacity-50"
            >
              {alreadyPassedPending ? 'Đã cho qua' : 'Cho qua'}
            </button>
          )}
        </div>
      )}

      {awaitingMyInsert && (
        <div className="space-y-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-center text-xs text-emerald-100">
          <p className="font-bold">Gỡ Bom thành công! Giấu lại Mèo Nổ vào vị trí nào?</p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {(
              [
                { key: 'top', label: 'Trên cùng', show: true },
                { key: 'second', label: 'Vị trí thứ 2', show: state.drawPileCount >= 1 },
                { key: 'middle', label: 'Chính giữa', show: state.drawPileCount >= 2 },
                { key: 'bottom', label: 'Dưới đáy', show: state.drawPileCount >= 1 },
              ] as const
            )
              .filter((o) => o.show)
              .map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setInsertPreset(opt.key)}
                  className={`rounded-lg border px-3 py-1.5 font-bold ${
                    insertPreset === opt.key
                      ? 'border-emerald-300 bg-emerald-500 text-slate-950'
                      : 'border-slate-600 bg-slate-800 text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            <button
              type="button"
              disabled={isSending}
              onClick={() =>
                void send({
                  type: 'insert_exploding_kitten',
                  insertIndex: resolveInsertIndex(insertPreset, state.drawPileCount),
                })
              }
              className="rounded-lg bg-emerald-500 px-3 py-1.5 font-extrabold text-slate-950 disabled:opacity-50"
            >
              Giấu bom
            </button>
          </div>
        </div>
      )}

      {isMyTurn && (
        <div className="flex justify-center">
          <button
            type="button"
            disabled={isSending}
            onClick={() => void send({ type: 'draw_card' })}
            className="inline-flex items-center gap-2 min-h-11 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            {isSending && <Loader2 className="h-4 w-4 animate-spin" />}
            Rút bài &amp; kết thúc lượt
          </button>
        </div>
      )}

      {mySide && match.status === 'in_progress' && !isMyTurn && !pending && !awaitingMyInsert && (
        <p className="text-center text-xs text-slate-300">
          {iAmAlive
            ? 'Đang chờ ' +
              (match.sides.find((s) => s.sideNo === state.activeSide)?.displayName ??
                'người chơi tiếp theo')
            : 'Bạn đã bị loại. Cùng theo dõi phần còn lại của ván nhé!'}
        </p>
      )}
      {!mySide && (
        <p className="inline-flex w-full items-center justify-center gap-1.5 text-xs text-indigo-200">
          <Eye className="h-3.5 w-3.5" /> Đang xem trực tiếp
        </p>
      )}

      {error && (
        <p role="alert" className="text-center text-xs font-semibold text-rose-300">
          {error}
        </p>
      )}

      {priv?.peekedTopCards && (
        <div className="rounded-xl border border-indigo-500/40 bg-indigo-500/10 p-3 text-center text-xs text-indigo-100">
          <p className="font-bold">{priv.peekedTopCards.length} lá trên cùng · Chỉ bạn thấy</p>
          <p className="mt-1">
            {priv.peekedTopCards.map((c) => CARD_ART[c.kind][1]).join('  →  ')}
          </p>
        </div>
      )}

      {isMyTurn && aliveOpponents.length > 1 && (
        <div className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2 text-xs">
          <span className="font-semibold text-slate-300">Lấy bài của</span>
          {aliveOpponents.map((oppSide) => {
            const sideInfo = match.sides.find((s) => s.sideNo === oppSide);
            const isPicked = effectiveTarget === oppSide;
            return (
              <button
                key={oppSide}
                type="button"
                onClick={() => setSelectedTargetSide(oppSide)}
                className={`rounded-lg border px-2.5 py-1 font-bold transition ${
                  isPicked
                    ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                    : 'border-slate-700 bg-slate-800/80 text-slate-300 hover:border-slate-600'
                }`}
              >
                {sideInfo?.displayName ?? `Ghế ${oppSide}`}
                {sideInfo?.isBot ? ' · Máy' : ''}
              </button>
            );
          })}
        </div>
      )}

      {priv && iAmAlive && (
        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 lg:grid-cols-6">
          {priv.myHand.map((card) => {
            const isCat = card.kind.startsWith('cat_');
            const sameCount = kindCounts.get(card.kind) ?? 0;
            const hasPair = !isCat || sameCount >= 2;
            const [Icon, label, tint] = CARD_ART[card.kind];
            const playable = isMyTurn && !UNPLAYABLE.has(card.kind) && hasPair;
            return (
              <button
                key={card.id}
                type="button"
                disabled={!playable || isSending}
                onClick={() => playCard(card)}
                title={
                  isCat && !hasPair ? 'Cần 2 lá Mèo giống nhau để đánh cặp cướp bài' : undefined
                }
                className={`relative flex flex-col items-center justify-center gap-1 rounded-xl border-2 px-1 py-2 text-xs font-extrabold transition ${
                  playable
                    ? '-translate-y-1 border-emerald-400 bg-slate-800 text-white hover:-translate-y-2'
                    : 'border-slate-700 bg-slate-900 text-slate-400'
                } disabled:cursor-default`}
              >
                <Icon className={`size-6 ${tint}`} />
                <span>{label}</span>
                {isCat && !hasPair && (
                  <span className="text-[10px] font-normal">Cần thêm 1 lá</span>
                )}
                {isCat && sameCount >= 2 && (
                  <span className="absolute top-1 right-1 rounded bg-amber-500/25 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-200">
                    ×{sameCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
});
