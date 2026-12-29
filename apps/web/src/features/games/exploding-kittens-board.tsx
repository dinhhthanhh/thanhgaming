'use client';

import type { EkCard, ExplodingKittensPublicState, MatchView } from '@thanhgaming/contracts';
import { Bomb, Eye, Loader2, Shield, Trophy } from 'lucide-react';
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

const KIND_LABEL: Readonly<Record<string, string>> = {
  exploding_kitten: '💣 Mèo Nổ',
  defuse: '🛠️ Gỡ Bom',
  attack: '⚡ Tấn Công',
  skip: '🏃 Bỏ Lượt',
  shuffle: '🔀 Xào Bài',
  see_the_future: '🔮 Nhìn Trước',
  favor: '🎁 Xin Bài',
  cat_pair: '🐾 Cặp Mèo (cướp bài)',
  nope: '🛑 Không!',
  cat_taco: '🌮 Mèo Taco',
  cat_rainbow: '🌈 Mèo Cầu Vồng',
  cat_beard: '🧔 Mèo Râu',
  cat_melon: '🍉 Mèo Dưa',
  cat_potato: '🥔 Mèo Khoai',
};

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
  const priv = match.myPrivateState as {
    myHand: EkCard[];
    peekedTopCards: EkCard[] | null;
    canPlayNope: boolean;
  } | null;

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
    state.phase === 'awaiting_defuse_insert' && state.activeSide === mySide?.sideNo;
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
    <div className="space-y-5 rounded-2xl border border-slate-800 bg-slate-950/80 p-4 sm:p-6">
      <div className="grid gap-2 sm:grid-cols-3">
        {state.players.map((p) => {
          const side = match.sides.find((s) => s.sideNo === p.sideNo);
          const active = match.status === 'in_progress' && state.activeSide === p.sideNo;
          return (
            <div
              key={p.sideNo}
              className={`rounded-xl border p-3 text-xs ${
                !p.isAlive
                  ? 'border-rose-900 bg-rose-950/30 opacity-60'
                  : active
                    ? 'border-emerald-400 bg-emerald-500/10'
                    : 'border-slate-800 bg-slate-900/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-white">
                  {side?.displayName ?? `Ghế ${p.sideNo}`}
                  {side?.isBot ? ' 🤖' : ''}
                  {mySide?.sideNo === p.sideNo ? ' (Bạn)' : ''}
                </span>
                <span className="text-slate-300">
                  {p.isAlive ? `${p.handCount} lá` : '💥 Đã nổ'}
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

      <div className="flex flex-wrap items-center justify-center gap-6 text-center text-xs text-slate-400">
        <div>
          <span className="inline-flex h-24 w-16 items-center justify-center rounded-xl border-2 border-slate-600 bg-slate-800 text-lg font-extrabold text-white">
            {state.drawPileCount}
          </span>
          <p className="mt-1">Chồng bài rút</p>
        </div>
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-rose-200">
          <Bomb className="mx-auto h-5 w-5" />
          <p className="mt-1 font-bold">Nguy cơ nổ: {bombPct}%</p>
          <p>{state.bombCountRemaining} quả Mèo Nổ còn trong chồng</p>
        </div>
      </div>

      <p className="text-center text-xs font-medium text-indigo-200/90">{state.lastEventText}</p>

      {match.status === 'completed' && (
        <div className="flex items-center justify-center gap-2 rounded-full bg-amber-500/20 px-5 py-2 text-sm font-extrabold text-amber-200">
          <Trophy className="h-5 w-5 text-amber-400" />
          Người sống sót: {winner?.displayName ?? `Ghế ${match.winnerSideNo}`}!
        </div>
      )}

      {pending && match.status === 'in_progress' && (
        <div className="flex flex-wrap items-center justify-center gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-100">
          <Shield className="h-4 w-4" />
          <span>
            {match.sides.find((s) => s.sideNo === pending.actorSide)?.displayName ??
              `Ghế #${pending.actorSide}`}{' '}
            đang tung {KIND_LABEL[pending.actionKind] ?? pending.actionKind}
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
              className="rounded-lg bg-rose-500 px-3 py-1.5 font-extrabold text-white hover:bg-rose-400 disabled:opacity-50"
            >
              🛑 KHÔNG!
            </button>
          )}
          {isEligibleForPendingReaction && (
            <button
              type="button"
              disabled={isSending || alreadyPassedPending}
              onClick={() => void send({ type: 'pass_nope' })}
              className="rounded-lg bg-slate-700 px-3 py-1.5 font-bold text-white hover:bg-slate-600 disabled:opacity-50"
            >
              {alreadyPassedPending ? 'Đã cho qua ✓' : 'Cho qua'}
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
              Giấu bom!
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
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            {isSending && <Loader2 className="h-4 w-4 animate-spin" />}
            Rút bài &amp; kết thúc lượt
          </button>
        </div>
      )}

      {!mySide && (
        <p className="inline-flex w-full items-center justify-center gap-1.5 text-xs text-indigo-200">
          <Eye className="h-3.5 w-3.5" /> Đang xem trực tiếp
        </p>
      )}

      {error && <p className="text-center text-xs font-semibold text-rose-300">{error}</p>}

      {priv?.peekedTopCards && (
        <div className="rounded-xl border border-indigo-500/40 bg-indigo-500/10 p-3 text-center text-xs text-indigo-100">
          <p className="font-bold">🔮 3 lá trên cùng (chỉ mình bạn thấy):</p>
          <p className="mt-1">
            {priv.peekedTopCards.map((c) => KIND_LABEL[c.kind] ?? c.kind).join('  →  ')}
          </p>
        </div>
      )}

      {isMyTurn && aliveOpponents.length > 1 && (
        <div className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2 text-xs">
          <span className="font-semibold text-slate-300">Mục tiêu cướp/xin bài:</span>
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
                {sideInfo?.isBot ? ' 🤖' : ''}
              </button>
            );
          })}
        </div>
      )}

      {priv && iAmAlive && (
        <div className="flex flex-wrap justify-center gap-2">
          {priv.myHand.map((card) => {
            const isCat = card.kind.startsWith('cat_');
            const sameCount = kindCounts.get(card.kind) ?? 0;
            const hasPair = !isCat || sameCount >= 2;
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
                className={`relative rounded-xl border-2 px-3 py-4 text-xs font-extrabold transition ${
                  playable
                    ? '-translate-y-1 border-emerald-400 bg-slate-800 text-white hover:-translate-y-2'
                    : 'border-slate-700 bg-slate-900 text-slate-400'
                } disabled:cursor-default`}
              >
                {KIND_LABEL[card.kind] ?? card.kind}
                {isCat && sameCount >= 2 && (
                  <span className="ml-1.5 rounded bg-amber-500/25 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-200">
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
