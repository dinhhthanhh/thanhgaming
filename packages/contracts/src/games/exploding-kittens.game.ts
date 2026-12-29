import { z } from 'zod';
import { createMulberry32, shuffleInPlace } from './prng.js';

export const EK_CAT_KINDS = [
  'cat_taco',
  'cat_rainbow',
  'cat_beard',
  'cat_melon',
  'cat_potato',
] as const;

export const EK_CARD_KINDS = [
  'exploding_kitten',
  'defuse',
  'attack',
  'skip',
  'shuffle',
  'see_the_future',
  'favor',
  'nope',
  ...EK_CAT_KINDS,
] as const;
export type EkCardKind = (typeof EK_CARD_KINDS)[number];

export interface EkCard {
  readonly id: string;
  readonly kind: EkCardKind;
}

export const ExplodingKittensConfigSchema = z.object({
  enableNopeCards: z.boolean().default(true),
});
export type ExplodingKittensConfig = z.infer<typeof ExplodingKittensConfigSchema>;

export const ExplodingKittensActionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('play_card'),
    cardId: z.string().min(1).max(40),
    secondCardId: z.string().min(1).max(40).optional(),
    targetSide: z.number().int().min(1).max(6).optional(),
  }),
  z.object({
    type: z.literal('draw_card'),
  }),
  z.object({
    type: z.literal('play_nope'),
  }),
  z.object({
    type: z.literal('pass_nope'),
  }),
  z.object({
    type: z.literal('resolve_pending_action'),
  }),
  z.object({
    type: z.literal('insert_exploding_kitten'),
    insertIndex: z.number().int().min(0).max(100),
  }),
]);
export type ExplodingKittensAction = z.infer<typeof ExplodingKittensActionSchema>;

export type EkInterruptibleKind =
  'attack' | 'skip' | 'shuffle' | 'see_the_future' | 'favor' | 'cat_pair';

export interface EkPendingAction {
  readonly actorSide: number;
  readonly actionKind: EkInterruptibleKind;
  readonly targetSide: number | null;
  readonly nopeCount: number;
  readonly lastNopedBySide: number | null;
  readonly passedSides: readonly number[];
}

export interface ExplodingKittensAuthoritativeState {
  readonly playerCount: number;
  readonly enableNopeCards: boolean;
  readonly activeSide: number;
  readonly turnsRemaining: number;
  readonly aliveSides: readonly number[];
  readonly hands: Readonly<Record<string, readonly EkCard[]>>;
  readonly drawPile: readonly EkCard[];
  readonly discardPile: readonly EkCard[];
  readonly peekedBySide: Readonly<Record<string, readonly EkCard[]>>;
  readonly phase: 'turn_play' | 'pending_nope' | 'awaiting_defuse_insert';
  readonly pendingAction: EkPendingAction | null;
  readonly turnCount: number;
  readonly lastEventText: string;
}

export interface EkPlayerPublicSummary {
  readonly sideNo: number;
  readonly isAlive: boolean;
  readonly handCount: number;
}

export interface ExplodingKittensPublicState {
  readonly playerCount: number;
  readonly enableNopeCards: boolean;
  readonly activeSide: number;
  readonly turnsRemaining: number;
  readonly aliveSides: readonly number[];
  readonly drawPileCount: number;
  readonly bombCountRemaining: number;
  readonly topDiscard: EkCard | null;
  readonly phase: 'turn_play' | 'pending_nope' | 'awaiting_defuse_insert';
  readonly pendingAction: EkPendingAction | null;
  readonly players: readonly EkPlayerPublicSummary[];
  readonly turnCount: number;
  readonly lastEventText: string;
}

export interface ExplodingKittensPrivateView {
  readonly myHand: readonly EkCard[];
  readonly peekedTopCards: readonly EkCard[] | null;
  readonly canPlayNope: boolean;
}

export type ExplodingKittensTransitionResult =
  | {
      readonly ok: true;
      readonly nextState: ExplodingKittensAuthoritativeState;
      readonly finished: boolean;
      readonly outcome: 'side_win' | null;
      readonly winnerSideNo: number | null;
    }
  | {
      readonly ok: false;
      readonly reason: string;
    };

function isCatCard(kind: EkCardKind): boolean {
  return (EK_CAT_KINDS as readonly string[]).includes(kind);
}

function getNextAliveSide(aliveSides: readonly number[], currentSide: number): number {
  if (aliveSides.length === 0) return currentSide;
  const sorted = [...aliveSides].sort((a, b) => a - b);
  for (const s of sorted) {
    if (s > currentSide) return s;
  }
  return sorted[0]!;
}

export function createInitialExplodingKittensState(
  playerCount: number,
  seed: string,
  rawConfig?: unknown,
): ExplodingKittensAuthoritativeState {
  const safeCount = Math.min(5, Math.max(2, Math.floor(playerCount)));
  const cfg = ExplodingKittensConfigSchema.parse(rawConfig ?? {});

  let seq = 1;
  const safePool: EkCard[] = [];
  const pushMany = (kind: EkCardKind, n: number) => {
    for (let i = 0; i < n; i += 1) {
      safePool.push({ id: `ek${seq++}`, kind });
    }
  };

  pushMany('attack', 4);
  pushMany('skip', 4);
  pushMany('favor', 4);
  pushMany('shuffle', 4);
  pushMany('see_the_future', 5);
  if (cfg.enableNopeCards) {
    pushMany('nope', 5);
  }
  for (const cat of EK_CAT_KINDS) {
    pushMany(cat, 4);
  }

  shuffleInPlace(safePool, `${seed}:safe`);

  const hands: Record<string, EkCard[]> = {};
  const aliveSides: number[] = [];
  for (let side = 1; side <= safeCount; side += 1) {
    aliveSides.push(side);
    const dealt = safePool.splice(0, 7);
    dealt.push({ id: `ek${seq++}`, kind: 'defuse' });
    hands[String(side)] = dealt;
  }

  // Add extra Defuse cards (2 extra for 2-3p, 1 extra for 4-5p) + (safeCount - 1) Exploding Kittens
  const extraDefuses = safeCount <= 3 ? 2 : 1;
  for (let d = 0; d < extraDefuses; d += 1) {
    safePool.push({ id: `ek${seq++}`, kind: 'defuse' });
  }
  for (let b = 0; b < safeCount - 1; b += 1) {
    safePool.push({ id: `ek${seq++}`, kind: 'exploding_kitten' });
  }

  shuffleInPlace(safePool, `${seed}:final`);

  return {
    playerCount: safeCount,
    enableNopeCards: cfg.enableNopeCards,
    activeSide: 1,
    turnsRemaining: 1,
    aliveSides,
    hands,
    drawPile: safePool,
    discardPile: [],
    peekedBySide: {},
    phase: 'turn_play',
    pendingAction: null,
    turnCount: 0,
    lastEventText: `Đã chia bài xong! Trong chồng bài đang ẩn chứa ${safeCount - 1} quả Mèo Nổ 💣!`,
  };
}

function isEligibleToNopeOrPass(
  state: ExplodingKittensAuthoritativeState,
  sideNo: number,
): boolean {
  if (!state.enableNopeCards || state.phase !== 'pending_nope' || !state.pendingAction) {
    return false;
  }
  if (!state.aliveSides.includes(sideNo)) return false;
  if (state.pendingAction.nopeCount % 2 === 0 && state.pendingAction.actorSide === sideNo) {
    return false;
  }
  if (state.pendingAction.lastNopedBySide === sideNo) {
    return false;
  }
  return true;
}

function canSidePlayNopeNow(state: ExplodingKittensAuthoritativeState, sideNo: number): boolean {
  if (!isEligibleToNopeOrPass(state, sideNo)) {
    return false;
  }
  return (state.hands[String(sideNo)] ?? []).some((c) => c.kind === 'nope');
}

export function projectExplodingKittensPublicState(
  state: ExplodingKittensAuthoritativeState,
): ExplodingKittensPublicState {
  const players: EkPlayerPublicSummary[] = [];
  for (let side = 1; side <= state.playerCount; side += 1) {
    players.push({
      sideNo: side,
      isAlive: state.aliveSides.includes(side),
      handCount: (state.hands[String(side)] ?? []).length,
    });
  }

  const bombCountRemaining = state.drawPile.filter((c) => c.kind === 'exploding_kitten').length;
  const topDiscard =
    state.discardPile.length > 0 ? (state.discardPile[state.discardPile.length - 1] ?? null) : null;

  return {
    playerCount: state.playerCount,
    enableNopeCards: state.enableNopeCards,
    activeSide: state.activeSide,
    turnsRemaining: state.turnsRemaining,
    aliveSides: state.aliveSides,
    drawPileCount: state.drawPile.length,
    bombCountRemaining,
    topDiscard,
    phase: state.phase,
    pendingAction: state.pendingAction,
    players,
    turnCount: state.turnCount,
    lastEventText: state.lastEventText,
  };
}

export function projectExplodingKittensPrivateView(
  state: ExplodingKittensAuthoritativeState,
  viewerSideNo: number | null,
): ExplodingKittensPrivateView | null {
  if (viewerSideNo === null || viewerSideNo < 1 || viewerSideNo > state.playerCount) {
    return null;
  }
  const peeked = state.peekedBySide[String(viewerSideNo)];
  return {
    myHand: state.hands[String(viewerSideNo)] ?? [],
    peekedTopCards: peeked && peeked.length > 0 ? peeked : null,
    canPlayNope: canSidePlayNopeNow(state, viewerSideNo),
  };
}

function executeResolvedActionEffect(
  state: ExplodingKittensAuthoritativeState,
  pending: EkPendingAction,
): ExplodingKittensAuthoritativeState {
  if (pending.nopeCount % 2 === 1) {
    return {
      ...state,
      phase: 'turn_play',
      pendingAction: null,
      lastEventText: `Lá bài của Ghế #${pending.actorSide} đã bị chặn đứng bởi lá KHÔNG! 🛑`,
    };
  }

  const actorSide = pending.actorSide;

  if (pending.actionKind === 'see_the_future') {
    const top3 = state.drawPile.slice(0, 3);
    return {
      ...state,
      phase: 'turn_play',
      pendingAction: null,
      peekedBySide: {
        ...state.peekedBySide,
        [String(actorSide)]: top3,
      },
      lastEventText: `Ghế #${actorSide} vừa bí mật nhìn thấu 3 lá đầu chồng bài 🔮!`,
    };
  }

  if (pending.actionKind === 'shuffle') {
    const nextDeck = shuffleInPlace([...state.drawPile], `ek:shuf:${state.turnCount}:${actorSide}`);
    return {
      ...state,
      drawPile: nextDeck,
      peekedBySide: {},
      phase: 'turn_play',
      pendingAction: null,
      lastEventText: `Ghế #${actorSide} đã xào tung chồng bài rút 🔀!`,
    };
  }

  if (pending.actionKind === 'skip') {
    const remaining = state.turnsRemaining - 1;
    const nextActive = remaining > 0 ? actorSide : getNextAliveSide(state.aliveSides, actorSide);
    return {
      ...state,
      activeSide: nextActive,
      turnsRemaining: remaining > 0 ? remaining : 1,
      phase: 'turn_play',
      pendingAction: null,
      turnCount: state.turnCount + 1,
      lastEventText:
        remaining > 0
          ? `Ghế #${actorSide} dùng Bỏ Lượt (còn ${remaining} lượt phải đi)!`
          : `Ghế #${actorSide} dùng Bỏ Lượt né rút bài thành công 🏃!`,
    };
  }

  if (pending.actionKind === 'attack') {
    const target = getNextAliveSide(state.aliveSides, actorSide);
    const stackedTurns = state.turnsRemaining > 1 ? state.turnsRemaining + 2 : 2;
    return {
      ...state,
      activeSide: target,
      turnsRemaining: stackedTurns,
      phase: 'turn_play',
      pendingAction: null,
      turnCount: state.turnCount + 1,
      lastEventText: `Ghế #${actorSide} tung TẤN CÔNG ⚡! Ghế #${target} phải chịu ${stackedTurns} lượt liên tiếp!`,
    };
  }

  if (pending.actionKind === 'favor' || pending.actionKind === 'cat_pair') {
    const target =
      pending.targetSide && state.aliveSides.includes(pending.targetSide)
        ? pending.targetSide
        : getNextAliveSide(state.aliveSides, actorSide);
    const targetHand = [...(state.hands[String(target)] ?? [])];
    if (targetHand.length === 0) {
      return {
        ...state,
        phase: 'turn_play',
        pendingAction: null,
        lastEventText: `Ghế #${target} đã hết sạch bài trên tay nên không cướp được lá nào!`,
      };
    }

    const rand = createMulberry32(`ek:steal:${state.turnCount}:${actorSide}:${target}`);
    const pickIdx =
      pending.actionKind === 'favor'
        ? // Favor takes a non-Defuse card first if target has one (smart victim choice!)
          Math.max(
            0,
            targetHand.findIndex((c) => c.kind !== 'defuse'),
          )
        : Math.floor(rand() * targetHand.length);
    const stolen = targetHand.splice(pickIdx, 1)[0]!;
    const actorHand = [...(state.hands[String(actorSide)] ?? []), stolen];

    return {
      ...state,
      hands: {
        ...state.hands,
        [String(target)]: targetHand,
        [String(actorSide)]: actorHand,
      },
      phase: 'turn_play',
      pendingAction: null,
      lastEventText: `Ghế #${actorSide} đã lấy được 1 lá bài từ tay Ghế #${target}!`,
    };
  }

  return { ...state, phase: 'turn_play', pendingAction: null };
}

export function applyExplodingKittensAction(
  state: ExplodingKittensAuthoritativeState,
  sideNo: number,
  rawAction: unknown,
): ExplodingKittensTransitionResult {
  if (!state.aliveSides.includes(sideNo)) {
    return { ok: false, reason: 'Bạn đã dính Mèo Nổ nên chỉ có thể theo dõi ván đấu.' };
  }

  const parsed = ExplodingKittensActionSchema.safeParse(rawAction);
  if (!parsed.success) {
    return { ok: false, reason: 'Thao tác Mèo Nổ không hợp lệ.' };
  }
  const action = parsed.data;

  // 1. Reaction phase: pending_nope
  if (state.phase === 'pending_nope' && state.pendingAction) {
    if (action.type === 'play_nope') {
      if (!canSidePlayNopeNow(state, sideNo)) {
        return { ok: false, reason: 'Bạn hiện không thể đánh lá Không! lúc này.' };
      }
      const hand = [...(state.hands[String(sideNo)] ?? [])];
      const nopeIdx = hand.findIndex((c) => c.kind === 'nope');
      if (nopeIdx < 0) {
        return { ok: false, reason: 'Bạn không có lá Không! trên tay.' };
      }
      const nopeCard = hand.splice(nopeIdx, 1)[0]!;
      const nextCount = state.pendingAction.nopeCount + 1;

      return {
        ok: true,
        finished: false,
        outcome: null,
        winnerSideNo: null,
        nextState: {
          ...state,
          hands: { ...state.hands, [String(sideNo)]: hand },
          discardPile: [...state.discardPile, nopeCard],
          pendingAction: {
            ...state.pendingAction,
            nopeCount: nextCount,
            lastNopedBySide: sideNo,
            passedSides: [],
          },
          lastEventText:
            nextCount % 2 === 1
              ? `Ghế #${sideNo} đập bàn lá KHÔNG! 🛑 (Chờ 3s xem có ai đè Không chồng Không!)`
              : `Ghế #${sideNo} tung KHÔNG CHỒNG KHÔNG (Vẫn thực thi hiệu ứng!) 🔥`,
        },
      };
    }

    if (action.type === 'pass_nope') {
      if (!isEligibleToNopeOrPass(state, sideNo)) {
        return {
          ok: false,
          reason: 'Bạn không thể bấm Cho qua với lá bài do chính mình vừa đánh.',
        };
      }
      if (state.pendingAction.passedSides.includes(sideNo)) {
        return { ok: false, reason: 'Bạn đã chọn Cho qua trước đó rồi.' };
      }
      const nextPassed = [...state.pendingAction.passedSides, sideNo];

      // Only auto-resolve when ALL eligible alive sides have passed (never inspect opponent hands -> zero oracle leak!)
      const anyoneLeftEligible = state.aliveSides.some(
        (s) => isEligibleToNopeOrPass(state, s) && !nextPassed.includes(s),
      );

      if (!anyoneLeftEligible) {
        const resolved = executeResolvedActionEffect(state, state.pendingAction);
        return {
          ok: true,
          finished: false,
          outcome: null,
          winnerSideNo: null,
          nextState: resolved,
        };
      }

      return {
        ok: true,
        finished: false,
        outcome: null,
        winnerSideNo: null,
        nextState: {
          ...state,
          pendingAction: {
            ...state.pendingAction,
            passedSides: nextPassed,
          },
        },
      };
    }

    if (action.type === 'resolve_pending_action') {
      const resolved = executeResolvedActionEffect(state, state.pendingAction);
      return {
        ok: true,
        finished: false,
        outcome: null,
        winnerSideNo: null,
        nextState: resolved,
      };
    }

    return {
      ok: false,
      reason: 'Đang trong 3 giây chờ phản ứng lá Không! — hãy chờ kết quả thực thi.',
    };
  }

  // 2. Defuse bomb insertion phase
  if (state.phase === 'awaiting_defuse_insert') {
    if (sideNo !== state.activeSide) {
      return { ok: false, reason: 'Đang chờ người chơi vừa Gỡ Bom giấu lại Mèo Nổ.' };
    }
    if (action.type !== 'insert_exploding_kitten') {
      return { ok: false, reason: 'Bạn hãy chọn vị trí nhét lại lá Mèo Nổ vào chồng bài!' };
    }

    const clampedIdx = Math.min(state.drawPile.length, Math.max(0, action.insertIndex));
    const nextDeck = [...state.drawPile];
    nextDeck.splice(clampedIdx, 0, {
      id: `ek-rehidden-${state.turnCount}-${sideNo}`,
      kind: 'exploding_kitten',
    });

    const remaining = state.turnsRemaining - 1;
    const nextActive = remaining > 0 ? sideNo : getNextAliveSide(state.aliveSides, sideNo);

    return {
      ok: true,
      finished: false,
      outcome: null,
      winnerSideNo: null,
      nextState: {
        ...state,
        drawPile: nextDeck,
        peekedBySide: {},
        activeSide: nextActive,
        turnsRemaining: remaining > 0 ? remaining : 1,
        phase: 'turn_play',
        turnCount: state.turnCount + 1,
        lastEventText: `Ghế #${sideNo} đã bí mật nhét lại Mèo Nổ vào chồng bài 😼! Tới lượt Ghế #${nextActive}.`,
      },
    };
  }

  // 3. Standard turn_play phase
  if (sideNo !== state.activeSide) {
    return { ok: false, reason: 'Chưa tới lượt của bạn.' };
  }

  if (action.type === 'draw_card') {
    const nextDeck = [...state.drawPile];
    const drawn = nextDeck.shift();

    if (!drawn) {
      return {
        ok: true,
        finished: true,
        outcome: 'side_win',
        winnerSideNo: sideNo,
        nextState: state,
      };
    }

    // Clear top-3 peek cache since top card was drawn
    const nextPeeked: Record<string, readonly EkCard[]> = {};

    if (drawn.kind === 'exploding_kitten') {
      const hand = [...(state.hands[String(sideNo)] ?? [])];
      const defuseIdx = hand.findIndex((c) => c.kind === 'defuse');

      if (defuseIdx >= 0) {
        const usedDefuse = hand.splice(defuseIdx, 1)[0]!;
        return {
          ok: true,
          finished: false,
          outcome: null,
          winnerSideNo: null,
          nextState: {
            ...state,
            drawPile: nextDeck,
            peekedBySide: nextPeeked,
            hands: { ...state.hands, [String(sideNo)]: hand },
            discardPile: [...state.discardPile, usedDefuse],
            phase: 'awaiting_defuse_insert',
            lastEventText: `😱 Ghế #${sideNo} bốc trúng MÈO NỔ nhưng kịp tung GỠ BOM 🛠️! Đang chọn chỗ giấu lại bom...`,
          },
        };
      }

      // BOOM! Player explodes and is eliminated!
      const nextAlive = state.aliveSides.filter((s) => s !== sideNo);
      const nextDiscard = [...state.discardPile, drawn, ...hand];
      const nextHands = { ...state.hands, [String(sideNo)]: [] };

      if (nextAlive.length <= 1) {
        const champion = nextAlive[0] ?? 1;
        return {
          ok: true,
          finished: true,
          outcome: 'side_win',
          winnerSideNo: champion,
          nextState: {
            ...state,
            aliveSides: nextAlive,
            drawPile: nextDeck,
            peekedBySide: nextPeeked,
            hands: nextHands,
            discardPile: nextDiscard,
            turnsRemaining: 0,
            turnCount: state.turnCount + 1,
            lastEventText: `💥 BÙM!! Ghế #${sideNo} bốc trúng Mèo Nổ không có Gỡ Bom! Ghế #${champion} sống sót cuối cùng và CHIẾN THẮNG! 🏆`,
          },
        };
      }

      const nextActive = getNextAliveSide(nextAlive, sideNo);
      return {
        ok: true,
        finished: false,
        outcome: null,
        winnerSideNo: null,
        nextState: {
          ...state,
          aliveSides: nextAlive,
          activeSide: nextActive,
          turnsRemaining: 1,
          drawPile: nextDeck,
          peekedBySide: nextPeeked,
          hands: nextHands,
          discardPile: nextDiscard,
          turnCount: state.turnCount + 1,
          lastEventText: `💥 BÙM!! Ghế #${sideNo} đã nổ tung và rời cuộc chơi! Còn ${nextAlive.length} người sống sót, tới lượt Ghế #${nextActive}.`,
        },
      };
    }

    // Safe card drawn!
    const nextHand = [...(state.hands[String(sideNo)] ?? []), drawn];
    const remaining = state.turnsRemaining - 1;
    const nextActive = remaining > 0 ? sideNo : getNextAliveSide(state.aliveSides, sideNo);

    return {
      ok: true,
      finished: false,
      outcome: null,
      winnerSideNo: null,
      nextState: {
        ...state,
        drawPile: nextDeck,
        peekedBySide: nextPeeked,
        hands: { ...state.hands, [String(sideNo)]: nextHand },
        activeSide: nextActive,
        turnsRemaining: remaining > 0 ? remaining : 1,
        turnCount: state.turnCount + 1,
        lastEventText:
          remaining > 0
            ? `Ghế #${sideNo} rút 1 lá an toàn (vẫn còn ${remaining} lượt phải đi)!`
            : `Ghế #${sideNo} rút 1 lá an toàn. Tới lượt Ghế #${nextActive}!`,
      },
    };
  }

  if (action.type !== 'play_card') {
    return { ok: false, reason: 'Hãy đánh bài trên tay hoặc bấm Rút bài để kết thúc lượt.' };
  }

  const hand = [...(state.hands[String(sideNo)] ?? [])];
  const idx1 = hand.findIndex((c) => c.id === action.cardId);
  if (idx1 < 0) {
    return { ok: false, reason: 'Không tìm thấy lá bài này trên tay bạn.' };
  }
  const card1 = hand[idx1]!;

  if (card1.kind === 'defuse' || card1.kind === 'nope' || card1.kind === 'exploding_kitten') {
    return {
      ok: false,
      reason:
        card1.kind === 'defuse'
          ? 'Lá Gỡ Bom tự động kích hoạt khi bạn bốc trúng Mèo Nổ!'
          : 'Lá Không! chỉ dùng để chặn khi người khác vừa đánh lá hành động.',
    };
  }

  let actionKind: EkInterruptibleKind;
  const playedCards: EkCard[] = [];

  if (isCatCard(card1.kind)) {
    let idx2 = -1;
    if (action.secondCardId && action.secondCardId !== card1.id) {
      idx2 = hand.findIndex((c) => c.id === action.secondCardId && c.kind === card1.kind);
    } else {
      idx2 = hand.findIndex((c, i) => i !== idx1 && c.kind === card1.kind);
    }
    if (idx2 < 0) {
      return {
        ok: false,
        reason: 'Lá Mèo thường cần đánh theo CẶP 2 lá giống nhau để cướp bài đối thủ!',
      };
    }
    const hi = Math.max(idx1, idx2);
    const lo = Math.min(idx1, idx2);
    playedCards.push(hand.splice(hi, 1)[0]!, hand.splice(lo, 1)[0]!);
    actionKind = 'cat_pair';
  } else {
    playedCards.push(hand.splice(idx1, 1)[0]!);
    actionKind = card1.kind as EkInterruptibleKind;
  }

  const validTarget =
    actionKind === 'favor' || actionKind === 'cat_pair'
      ? action.targetSide &&
        action.targetSide !== sideNo &&
        state.aliveSides.includes(action.targetSide)
        ? action.targetSide
        : getNextAliveSide(state.aliveSides, sideNo)
      : null;

  const pending: EkPendingAction = {
    actorSide: sideNo,
    actionKind,
    targetSide: validTarget,
    nopeCount: 0,
    lastNopedBySide: null,
    passedSides: [],
  };

  const baseUpdated: ExplodingKittensAuthoritativeState = {
    ...state,
    hands: { ...state.hands, [String(sideNo)]: hand },
    discardPile: [...state.discardPile, ...playedCards],
    phase: 'pending_nope',
    pendingAction: pending,
    lastEventText: state.enableNopeCards
      ? `Ghế #${sideNo} vừa tung bài — có 3 giây để chặn bằng lá KHÔNG! 🛑`
      : `Ghế #${sideNo} vừa tung bài!`,
  };

  const publicDiscardCount = [...state.discardPile, ...playedCards].filter(
    (c) => c.kind === 'nope',
  ).length;
  const allNopePubliclyGone = publicDiscardCount >= 5;

  if (!state.enableNopeCards || allNopePubliclyGone) {
    const resolved = executeResolvedActionEffect(baseUpdated, pending);
    return {
      ok: true,
      finished: false,
      outcome: null,
      winnerSideNo: null,
      nextState: resolved,
    };
  }

  return {
    ok: true,
    finished: false,
    outcome: null,
    winnerSideNo: null,
    nextState: baseUpdated,
  };
}

export function chooseExplodingKittensBotAction(
  state: ExplodingKittensAuthoritativeState,
  botSideNo: number,
): ExplodingKittensAction | null {
  if (!state.aliveSides.includes(botSideNo)) return null;

  if (state.phase === 'pending_nope' && state.pendingAction) {
    if (!isEligibleToNopeOrPass(state, botSideNo)) {
      return null;
    }
    if (canSidePlayNopeNow(state, botSideNo)) {
      const p = state.pendingAction;
      const hurtsMe =
        p.targetSide === botSideNo ||
        (p.actionKind === 'attack' &&
          getNextAliveSide(state.aliveSides, p.actorSide) === botSideNo);
      if (hurtsMe && p.nopeCount % 2 === 0) {
        return { type: 'play_nope' };
      }
    }
    if (!state.pendingAction.passedSides.includes(botSideNo)) {
      return { type: 'pass_nope' };
    }
    return null;
  }

  if (state.activeSide !== botSideNo) return null;

  if (state.phase === 'awaiting_defuse_insert') {
    // Smart Bot puts the Exploding Kitten near the top (0 or 1) to trap the next player!
    const idx = Math.min(state.drawPile.length, state.drawPile.length > 1 ? 1 : 0);
    return { type: 'insert_exploding_kitten', insertIndex: idx };
  }

  const hand = state.hands[String(botSideNo)] ?? [];
  const peeked = state.peekedBySide[String(botSideNo)];
  const topIsBomb = peeked?.[0]?.kind === 'exploding_kitten';

  // If Bot peeked and knows top card is an Exploding Kitten, immediately evade with Attack, Skip, or Shuffle!
  if (topIsBomb) {
    const evade = hand.find(
      (c) => c.kind === 'attack' || c.kind === 'skip' || c.kind === 'shuffle',
    );
    if (evade) {
      return { type: 'play_card', cardId: evade.id };
    }
  }

  // If deck is getting thin (<= 6 cards) and Bot hasn't peeked, play See the Future!
  if (!peeked && state.drawPile.length <= 6) {
    const stf = hand.find((c) => c.kind === 'see_the_future');
    if (stf) {
      return { type: 'play_card', cardId: stf.id };
    }
  }

  // Play Cat Pair or Favor only if an alive opponent actually has cards
  const richTarget = state.aliveSides.find(
    (s) => s !== botSideNo && (state.hands[String(s)]?.length ?? 0) > 0,
  );
  if (richTarget !== undefined) {
    const favor = hand.find((c) => c.kind === 'favor');
    if (favor) {
      return {
        type: 'play_card',
        cardId: favor.id,
        targetSide: richTarget,
      };
    }

    for (const catKind of EK_CAT_KINDS) {
      const matches = hand.filter((c) => c.kind === catKind);
      if (matches.length >= 2) {
        return {
          type: 'play_card',
          cardId: matches[0]!.id,
          secondCardId: matches[1]!.id,
          targetSide: richTarget,
        };
      }
    }
  }

  return { type: 'draw_card' };
}

export function chooseExplodingKittensTimeoutAction(
  state: ExplodingKittensAuthoritativeState,
): ExplodingKittensAction {
  if (state.phase === 'pending_nope') {
    return { type: 'resolve_pending_action' };
  }
  if (state.phase === 'awaiting_defuse_insert') {
    const mid = Math.floor(state.drawPile.length / 2);
    return { type: 'insert_exploding_kitten', insertIndex: mid };
  }
  return { type: 'draw_card' };
}
