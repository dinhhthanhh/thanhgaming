import { z } from 'zod';
import { shuffleInPlace } from './prng.js';

export const UNO_PLAY_COLORS = ['red', 'yellow', 'green', 'blue'] as const;
export const UnoPlayColorSchema = z.enum(UNO_PLAY_COLORS);
export type UnoPlayColor = z.infer<typeof UnoPlayColorSchema>;

export type UnoCardColor = UnoPlayColor | 'wild';
export type UnoCardKind = 'number' | 'skip' | 'reverse' | 'draw_two' | 'wild' | 'wild_draw_four';

export interface UnoCard {
  readonly id: string;
  readonly color: UnoCardColor;
  readonly kind: UnoCardKind;
  readonly value: number | null;
}

export const UnoConfigSchema = z.object({
  initialHandSize: z.number().int().min(5).max(10).default(7),
  allowDrawStacking: z.boolean().default(true),
});
export type UnoConfig = z.infer<typeof UnoConfigSchema>;

export const UnoActionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('play_card'),
    cardId: z.string().min(1).max(40),
    chosenColor: UnoPlayColorSchema.optional(),
  }),
  z.object({
    type: z.literal('draw_card'),
  }),
  z.object({
    type: z.literal('pass_turn'),
  }),
]);
export type UnoAction = z.infer<typeof UnoActionSchema>;

export interface UnoAuthoritativeState {
  readonly playerCount: number;
  readonly allowDrawStacking: boolean;
  readonly activeSide: number;
  readonly direction: 1 | -1;
  readonly currentColor: UnoPlayColor;
  readonly topDiscard: UnoCard;
  readonly discardPile: readonly UnoCard[];
  readonly drawPile: readonly UnoCard[];
  readonly hands: Readonly<Record<string, readonly UnoCard[]>>;
  readonly pendingDrawCount: number;
  readonly drawnCardIdThisTurn: string | null;
  readonly phase: 'play_or_draw' | 'drew_playable';
  readonly turnCount: number;
  readonly lastEventText: string;
}

export interface UnoPlayerSummary {
  readonly sideNo: number;
  readonly handCount: number;
  readonly hasUno: boolean;
}

export interface UnoPublicState {
  readonly playerCount: number;
  readonly allowDrawStacking: boolean;
  readonly activeSide: number;
  readonly direction: 1 | -1;
  readonly currentColor: UnoPlayColor;
  readonly topDiscard: UnoCard;
  readonly drawPileCount: number;
  readonly pendingDrawCount: number;
  readonly phase: 'play_or_draw' | 'drew_playable';
  readonly players: readonly UnoPlayerSummary[];
  readonly turnCount: number;
  readonly lastEventText: string;
}

export interface UnoPrivateView {
  readonly myHand: readonly UnoCard[];
  readonly playableCardIds: readonly string[];
}

export type UnoTransitionResult =
  | {
      readonly ok: true;
      readonly nextState: UnoAuthoritativeState;
      readonly finished: boolean;
      readonly outcome: 'side_win' | null;
      readonly winnerSideNo: number | null;
    }
  | {
      readonly ok: false;
      readonly reason: string;
    };

const COLOR_LABELS_VI: Readonly<Record<UnoPlayColor, string>> = {
  red: 'Đỏ',
  yellow: 'Vàng',
  green: 'Xanh Lá',
  blue: 'Xanh Dương',
};

function buildStandardUnoDeck(seed: string): UnoCard[] {
  const deck: UnoCard[] = [];
  let seq = 1;

  for (const color of UNO_PLAY_COLORS) {
    deck.push({ id: `u${seq++}`, color, kind: 'number', value: 0 });
    for (let num = 1; num <= 9; num += 1) {
      deck.push({ id: `u${seq++}`, color, kind: 'number', value: num });
      deck.push({ id: `u${seq++}`, color, kind: 'number', value: num });
    }
    for (let k = 0; k < 2; k += 1) {
      deck.push({ id: `u${seq++}`, color, kind: 'skip', value: null });
      deck.push({ id: `u${seq++}`, color, kind: 'reverse', value: null });
      deck.push({ id: `u${seq++}`, color, kind: 'draw_two', value: null });
    }
  }

  for (let w = 0; w < 4; w += 1) {
    deck.push({ id: `u${seq++}`, color: 'wild', kind: 'wild', value: null });
    deck.push({ id: `u${seq++}`, color: 'wild', kind: 'wild_draw_four', value: null });
  }

  return shuffleInPlace(deck, seed);
}

function advanceSide(current: number, playerCount: number, direction: 1 | -1, steps = 1): number {
  let idx = current - 1;
  for (let s = 0; s < steps; s += 1) {
    idx = (idx + direction + playerCount) % playerCount;
  }
  return idx + 1;
}

function drawCardsFromDeck(
  drawPile: readonly UnoCard[],
  discardPile: readonly UnoCard[],
  count: number,
  seedHint: string,
): {
  readonly drawn: UnoCard[];
  readonly nextDrawPile: UnoCard[];
  readonly nextDiscardPile: UnoCard[];
} {
  const workingDraw = [...drawPile];
  let workingDiscard = [...discardPile];
  const drawn: UnoCard[] = [];

  for (let i = 0; i < count; i += 1) {
    if (workingDraw.length === 0 && workingDiscard.length > 0) {
      const reshuffled = shuffleInPlace([...workingDiscard], seedHint);
      workingDiscard = [];
      workingDraw.push(...reshuffled);
    }
    const top = workingDraw.shift();
    if (!top) break;
    drawn.push(top);
  }

  return {
    drawn,
    nextDrawPile: workingDraw,
    nextDiscardPile: workingDiscard,
  };
}

function isUnoCardPlayable(
  card: UnoCard,
  topDiscard: UnoCard,
  currentColor: UnoPlayColor,
  pendingDrawCount: number,
  allowDrawStacking: boolean,
): boolean {
  if (pendingDrawCount > 0) {
    if (!allowDrawStacking) return false;
    if (topDiscard.kind === 'draw_two') {
      return card.kind === 'draw_two' || card.kind === 'wild_draw_four';
    }
    if (topDiscard.kind === 'wild_draw_four') {
      return card.kind === 'wild_draw_four';
    }
    return false;
  }

  if (card.color === 'wild') return true;
  if (card.color === currentColor) return true;
  if (card.kind === 'number' && topDiscard.kind === 'number' && card.value === topDiscard.value) {
    return true;
  }
  if (card.kind !== 'number' && card.kind === topDiscard.kind) {
    return true;
  }
  return false;
}

function getPlayableUnoCardIds(state: UnoAuthoritativeState, sideNo: number): string[] {
  if (state.activeSide !== sideNo) return [];
  const hand = state.hands[String(sideNo)] ?? [];

  if (state.phase === 'drew_playable' && state.drawnCardIdThisTurn) {
    const drawn = hand.find((c) => c.id === state.drawnCardIdThisTurn);
    return drawn &&
      isUnoCardPlayable(
        drawn,
        state.topDiscard,
        state.currentColor,
        state.pendingDrawCount,
        state.allowDrawStacking,
      )
      ? [drawn.id]
      : [];
  }

  return hand
    .filter((c) =>
      isUnoCardPlayable(
        c,
        state.topDiscard,
        state.currentColor,
        state.pendingDrawCount,
        state.allowDrawStacking,
      ),
    )
    .map((c) => c.id);
}

export function createInitialUnoState(
  playerCount: number,
  seed: string,
  rawConfig?: unknown,
): UnoAuthoritativeState {
  const safeCount = Math.min(6, Math.max(2, Math.floor(playerCount)));
  const cfg = UnoConfigSchema.parse(rawConfig ?? {});
  const deck = buildStandardUnoDeck(seed);

  const hands: Record<string, UnoCard[]> = {};
  for (let side = 1; side <= safeCount; side += 1) {
    hands[String(side)] = deck.splice(0, cfg.initialHandSize);
  }

  // Pick a clean number card as the starting topDiscard
  let startIdx = deck.findIndex((c) => c.kind === 'number' && c.color !== 'wild');
  if (startIdx < 0) startIdx = 0;
  const topDiscard = deck.splice(startIdx, 1)[0]!;
  const startColor: UnoPlayColor = topDiscard.color === 'wild' ? 'red' : topDiscard.color;

  return {
    playerCount: safeCount,
    allowDrawStacking: cfg.allowDrawStacking,
    activeSide: 1,
    direction: 1,
    currentColor: startColor,
    topDiscard,
    discardPile: [],
    drawPile: deck,
    hands,
    pendingDrawCount: 0,
    drawnCardIdThisTurn: null,
    phase: 'play_or_draw',
    turnCount: 0,
    lastEventText: `Bắt đầu ván UNO! Lá mở màn màu ${COLOR_LABELS_VI[startColor]}.`,
  };
}

export function projectUnoPublicState(state: UnoAuthoritativeState): UnoPublicState {
  const players: UnoPlayerSummary[] = [];
  for (let side = 1; side <= state.playerCount; side += 1) {
    const count = (state.hands[String(side)] ?? []).length;
    players.push({
      sideNo: side,
      handCount: count,
      hasUno: count === 1,
    });
  }

  return {
    playerCount: state.playerCount,
    allowDrawStacking: state.allowDrawStacking,
    activeSide: state.activeSide,
    direction: state.direction,
    currentColor: state.currentColor,
    topDiscard: state.topDiscard,
    drawPileCount: state.drawPile.length,
    pendingDrawCount: state.pendingDrawCount,
    phase: state.phase,
    players,
    turnCount: state.turnCount,
    lastEventText: state.lastEventText,
  };
}

export function projectUnoPrivateView(
  state: UnoAuthoritativeState,
  viewerSideNo: number | null,
): UnoPrivateView | null {
  if (viewerSideNo === null || viewerSideNo < 1 || viewerSideNo > state.playerCount) {
    return null;
  }
  const myHand = state.hands[String(viewerSideNo)] ?? [];
  return {
    myHand,
    playableCardIds: getPlayableUnoCardIds(state, viewerSideNo),
  };
}

export function applyUnoAction(
  state: UnoAuthoritativeState,
  sideNo: number,
  rawAction: unknown,
): UnoTransitionResult {
  if (sideNo !== state.activeSide) {
    return { ok: false, reason: 'Chưa tới lượt đánh bài của bạn.' };
  }

  const parsed = UnoActionSchema.safeParse(rawAction);
  if (!parsed.success) {
    return { ok: false, reason: 'Thao tác đánh bài UNO không hợp lệ.' };
  }

  const action = parsed.data;
  const hand = [...(state.hands[String(sideNo)] ?? [])];

  if (action.type === 'pass_turn') {
    if (state.phase !== 'drew_playable') {
      return { ok: false, reason: 'Bạn cần đánh bài hoặc rút bài trước khi qua lượt.' };
    }
    const nextSide = advanceSide(sideNo, state.playerCount, state.direction, 1);
    return {
      ok: true,
      finished: false,
      outcome: null,
      winnerSideNo: null,
      nextState: {
        ...state,
        activeSide: nextSide,
        phase: 'play_or_draw',
        drawnCardIdThisTurn: null,
        turnCount: state.turnCount + 1,
        lastEventText: `Ghế #${sideNo} giữ lá vừa rút và nhường lượt.`,
      },
    };
  }

  if (action.type === 'draw_card') {
    if (state.phase === 'drew_playable') {
      return {
        ok: false,
        reason: 'Bạn vừa rút bài rồi — hãy đánh lá đó hoặc bấm Qua lượt.',
      };
    }

    if (state.pendingDrawCount > 0) {
      const penalty = state.pendingDrawCount;
      const drawRes = drawCardsFromDeck(
        state.drawPile,
        state.discardPile,
        penalty,
        `uno:draw:${state.turnCount}`,
      );
      const nextHands = {
        ...state.hands,
        [String(sideNo)]: [...hand, ...drawRes.drawn],
      };
      const nextSide = advanceSide(sideNo, state.playerCount, state.direction, 1);
      return {
        ok: true,
        finished: false,
        outcome: null,
        winnerSideNo: null,
        nextState: {
          ...state,
          hands: nextHands,
          drawPile: drawRes.nextDrawPile,
          discardPile: drawRes.nextDiscardPile,
          activeSide: nextSide,
          pendingDrawCount: 0,
          phase: 'play_or_draw',
          drawnCardIdThisTurn: null,
          turnCount: state.turnCount + 1,
          lastEventText:
            drawRes.drawn.length === 0
              ? `Hết sạch bài để rút! Ghế #${sideNo} qua lượt.`
              : drawRes.drawn.length < penalty
                ? `Ghế #${sideNo} nhận ${drawRes.drawn.length} lá phạt (cạn chồng bài) và chuyển lượt!`
                : `Ghế #${sideNo} nhận ${penalty} lá phạt và chuyển lượt!`,
        },
      };
    }

    const drawRes = drawCardsFromDeck(
      state.drawPile,
      state.discardPile,
      1,
      `uno:single:${state.turnCount}`,
    );
    const drawnCard = drawRes.drawn[0];
    const nextHands = {
      ...state.hands,
      [String(sideNo)]: drawnCard ? [...hand, drawnCard] : hand,
    };

    if (
      drawnCard &&
      isUnoCardPlayable(drawnCard, state.topDiscard, state.currentColor, 0, state.allowDrawStacking)
    ) {
      return {
        ok: true,
        finished: false,
        outcome: null,
        winnerSideNo: null,
        nextState: {
          ...state,
          hands: nextHands,
          drawPile: drawRes.nextDrawPile,
          discardPile: drawRes.nextDiscardPile,
          phase: 'drew_playable',
          drawnCardIdThisTurn: drawnCard.id,
          lastEventText: `Ghế #${sideNo} vừa bốc được lá đánh được ngay!`,
        },
      };
    }

    const nextSide = advanceSide(sideNo, state.playerCount, state.direction, 1);
    return {
      ok: true,
      finished: false,
      outcome: null,
      winnerSideNo: null,
      nextState: {
        ...state,
        hands: nextHands,
        drawPile: drawRes.nextDrawPile,
        discardPile: drawRes.nextDiscardPile,
        activeSide: nextSide,
        phase: 'play_or_draw',
        drawnCardIdThisTurn: null,
        turnCount: state.turnCount + 1,
        lastEventText: drawnCard
          ? `Ghế #${sideNo} rút 1 lá và qua lượt.`
          : `Hết sạch bài để rút! Ghế #${sideNo} qua lượt.`,
      },
    };
  }

  // action.type === 'play_card'
  const playableIds = getPlayableUnoCardIds(state, sideNo);
  if (!playableIds.includes(action.cardId)) {
    return {
      ok: false,
      reason:
        state.pendingDrawCount > 0
          ? 'Đang bị cộng bài phạt — bạn chỉ được đè lá +2/+4 hoặc bấm Rút bài phạt!'
          : 'Lá bài này không cùng màu hoặc cùng số/ký hiệu với bài trên bàn.',
    };
  }

  const cardIdx = hand.findIndex((c) => c.id === action.cardId);
  if (cardIdx < 0) {
    return { ok: false, reason: 'Không tìm thấy lá bài trên tay bạn.' };
  }
  const playedCard = hand[cardIdx]!;
  hand.splice(cardIdx, 1);

  const nextColor: UnoPlayColor =
    playedCard.color === 'wild' ? (action.chosenColor ?? 'red') : playedCard.color;
  const nextDiscardPile = [...state.discardPile, state.topDiscard];
  let nextHands: Record<string, readonly UnoCard[]> = {
    ...state.hands,
    [String(sideNo)]: hand,
  };
  let nextDrawPile = [...state.drawPile];
  let workingDiscard = nextDiscardPile;

  // Immediate win check when hand reaches 0 cards!
  if (hand.length === 0) {
    return {
      ok: true,
      finished: true,
      outcome: 'side_win',
      winnerSideNo: sideNo,
      nextState: {
        ...state,
        hands: nextHands,
        topDiscard: playedCard,
        discardPile: workingDiscard,
        currentColor: nextColor,
        pendingDrawCount: 0,
        phase: 'play_or_draw',
        drawnCardIdThisTurn: null,
        turnCount: state.turnCount + 1,
        lastEventText: `Ghế #${sideNo} đã đánh hết lá bài cuối cùng — CHIẾN THẮNG UNO! 🏆`,
      },
    };
  }

  const unoShout = hand.length === 1 ? ' (Hô UNO — chỉ còn 1 lá!)' : '';
  let nextDirection = state.direction;
  let nextSide = advanceSide(sideNo, state.playerCount, nextDirection, 1);
  let nextPendingDraw = state.pendingDrawCount;
  let eventText = `Ghế #${sideNo} đánh bài màu ${COLOR_LABELS_VI[nextColor]}${unoShout}.`;

  if (playedCard.kind === 'reverse') {
    if (state.playerCount === 2) {
      // Official 2-player rule: Reverse acts like Skip!
      nextSide = sideNo;
      eventText = `Ghế #${sideNo} đánh Đổi Chiều (2 người = Mất lượt đối thủ, được đánh tiếp!)${unoShout}`;
    } else {
      nextDirection = state.direction === 1 ? -1 : 1;
      nextSide = advanceSide(sideNo, state.playerCount, nextDirection, 1);
      eventText = `Ghế #${sideNo} đánh Đổi Chiều vòng bài!${unoShout}`;
    }
  } else if (playedCard.kind === 'skip') {
    const skipped = advanceSide(sideNo, state.playerCount, nextDirection, 1);
    nextSide = advanceSide(sideNo, state.playerCount, nextDirection, 2);
    eventText = `Ghế #${sideNo} đánh Cấm Lượt Ghế #${skipped}!${unoShout}`;
  } else if (playedCard.kind === 'draw_two' || playedCard.kind === 'wild_draw_four') {
    const added = playedCard.kind === 'draw_two' ? 2 : 4;
    const totalPenalty = state.pendingDrawCount + added;
    const targetSide = advanceSide(sideNo, state.playerCount, nextDirection, 1);
    const targetHand = nextHands[String(targetSide)] ?? [];
    const targetCanStack =
      state.allowDrawStacking &&
      targetHand.some((c) =>
        playedCard.kind === 'draw_two'
          ? c.kind === 'draw_two' || c.kind === 'wild_draw_four'
          : c.kind === 'wild_draw_four',
      );

    if (targetCanStack) {
      nextPendingDraw = totalPenalty;
      nextSide = targetSide;
      eventText =
        `Ghế #${sideNo} tung +${added} (tổng phạt +${totalPenalty}, màu ${COLOR_LABELS_VI[nextColor]}) — Ghế #${targetSide} có thể chồng tiếp hoặc rút phạt!` +
        unoShout;
    } else {
      const dealt = drawCardsFromDeck(
        nextDrawPile,
        workingDiscard,
        totalPenalty,
        `uno:pen:${state.turnCount}`,
      );
      nextDrawPile = dealt.nextDrawPile;
      workingDiscard = dealt.nextDiscardPile;
      nextHands = {
        ...nextHands,
        [String(targetSide)]: [...targetHand, ...dealt.drawn],
      };
      nextPendingDraw = 0;
      nextSide = advanceSide(sideNo, state.playerCount, nextDirection, 2);
      eventText =
        `Ghế #${sideNo} tung +${added} (màu ${COLOR_LABELS_VI[nextColor]})! Ghế #${targetSide} rút ${totalPenalty} lá và mất lượt!` +
        unoShout;
    }
  } else if (playedCard.kind === 'wild') {
    eventText = `Ghế #${sideNo} đánh Đổi Màu sang ${COLOR_LABELS_VI[nextColor]}!${unoShout}`;
  }

  return {
    ok: true,
    finished: false,
    outcome: null,
    winnerSideNo: null,
    nextState: {
      ...state,
      hands: nextHands,
      drawPile: nextDrawPile,
      discardPile: workingDiscard,
      topDiscard: playedCard,
      currentColor: nextColor,
      direction: nextDirection,
      activeSide: nextSide,
      pendingDrawCount: nextPendingDraw,
      phase: 'play_or_draw',
      drawnCardIdThisTurn: null,
      turnCount: state.turnCount + 1,
      lastEventText: eventText,
    },
  };
}

function pickDominantHandColor(hand: readonly UnoCard[]): UnoPlayColor {
  const counts: Record<UnoPlayColor, number> = { red: 0, yellow: 0, green: 0, blue: 0 };
  for (const c of hand) {
    if (c.color !== 'wild') {
      counts[c.color] += 1;
    }
  }
  let best: UnoPlayColor = 'red';
  let bestVal = -1;
  for (const col of UNO_PLAY_COLORS) {
    if (counts[col] > bestVal) {
      bestVal = counts[col];
      best = col;
    }
  }
  return best;
}

export function chooseUnoBotAction(
  state: UnoAuthoritativeState,
  botSideNo: number,
): UnoAction | null {
  if (state.activeSide !== botSideNo) return null;
  const hand = state.hands[String(botSideNo)] ?? [];
  const playableIds = getPlayableUnoCardIds(state, botSideNo);

  if (playableIds.length === 0) {
    return state.phase === 'drew_playable' ? { type: 'pass_turn' } : { type: 'draw_card' };
  }

  const playableCards = hand.filter((c) => playableIds.includes(c.id));
  // Prefer non-wild action cards -> high numbers -> wild -> wild_draw_four
  playableCards.sort((a, b) => {
    const score = (c: UnoCard): number => {
      if (c.kind === 'draw_two' || c.kind === 'skip' || c.kind === 'reverse') return 50;
      if (c.kind === 'number') return 20 + (c.value ?? 0);
      if (c.kind === 'wild') return 10;
      return 5;
    };
    return score(b) - score(a);
  });

  const chosen = playableCards[0]!;
  if (chosen.color === 'wild') {
    const remaining = hand.filter((c) => c.id !== chosen.id);
    return {
      type: 'play_card',
      cardId: chosen.id,
      chosenColor: pickDominantHandColor(remaining),
    };
  }

  return { type: 'play_card', cardId: chosen.id };
}

export function chooseUnoTimeoutAction(state: UnoAuthoritativeState): UnoAction {
  return state.phase === 'drew_playable' ? { type: 'pass_turn' } : { type: 'draw_card' };
}
