import { z } from 'zod';
import {
  DRAWER_POINTS_BY_DIFFICULTY,
  DRAW_GUESS_DIFFICULTY_LABELS_VI,
  type DrawGuessDifficulty,
  type DrawGuessOnlineWordPools,
  type DrawGuessWordOption,
  buildHintRevealOrder,
  classifyVietnameseGuess,
  computeMaxHintsForWord,
  formatMaskedWord,
  normalizeVietnameseGuess,
  pickWordChoicesForTurn,
} from './draw-guess-words.js';

export const DrawAndGuessConfigSchema = z.object({
  rounds: z.number().int().min(1).max(5).default(2),
  drawDurationSeconds: z.number().int().min(45).max(120).default(80),
});
export type DrawAndGuessConfig = z.infer<typeof DrawAndGuessConfigSchema>;

export const DrawAndGuessActionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('choose_word'),
    choiceIndex: z.number().int().min(0).max(2),
  }),
  z.object({
    type: z.literal('reroll_words'),
  }),
  z.object({
    type: z.literal('submit_guess'),
    text: z.string().trim().min(1).max(80),
  }),
  z.object({
    type: z.literal('reveal_hint'),
  }),
  z.object({
    type: z.literal('advance_phase'),
  }),
]);
export type DrawAndGuessAction = z.infer<typeof DrawAndGuessActionSchema>;

export interface DrawGuessTurnSummary {
  readonly turnIndex: number;
  readonly roundNumber: number;
  readonly drawerSide: number;
  readonly word: string;
  readonly difficulty: DrawGuessDifficulty;
  readonly category: string;
  readonly drawerPoints: number;
  readonly pointsBySide: Readonly<Record<string, number>>;
  readonly reasonText: string;
}

export interface DrawGuessChatEntry {
  readonly id: string;
  readonly sideNo: number | null;
  readonly kind: 'chat' | 'correct' | 'system';
  readonly text: string;
  readonly pointsAwarded?: number;
}

export interface DrawGuessPrivateNotice {
  readonly seq: number;
  readonly kind: 'close' | 'info';
  readonly text: string;
}

export interface DrawAndGuessAuthoritativeState {
  readonly playerCount: number;
  readonly totalRounds: number;
  readonly drawDurationSeconds: number;
  readonly seed: string;
  readonly roundNumber: number;
  readonly turnIndex: number;
  readonly drawerSide: number;
  readonly activeSide: number;
  readonly phase: 'choosing_word' | 'drawing' | 'round_reveal';
  readonly wordChoices: readonly [DrawGuessWordOption, DrawGuessWordOption, DrawGuessWordOption];
  readonly rerollsRemaining: number;
  readonly secretWord: string | null;
  readonly difficulty: DrawGuessDifficulty | null;
  readonly wordCategory: string | null;
  readonly drawerMaxPoints: number;
  readonly drawStartedAtMs: number | null;
  readonly hintOrder: readonly number[];
  readonly maxHints: number;
  readonly revealedIndices: readonly number[];
  readonly scores: Readonly<Record<string, number>>;
  readonly turnPointsEarned: Readonly<Record<string, number>>;
  readonly turnHistory: readonly DrawGuessTurnSummary[];
  readonly guessedSides: readonly number[];
  readonly drawerAwardedPoints: number;
  readonly usedWordsNormalized: readonly string[];
  readonly publicChat: readonly DrawGuessChatEntry[];
  readonly privateNotices: Readonly<Record<string, DrawGuessPrivateNotice>>;
  readonly chatSeq: number;
  readonly noticeSeq: number;
  readonly lastEventText: string;
}

export interface DrawAndGuessPublicState {
  readonly playerCount: number;
  readonly totalRounds: number;
  readonly drawDurationSeconds: number;
  readonly roundNumber: number;
  readonly turnIndex: number;
  readonly drawerSide: number;
  readonly activeSide: number;
  readonly phase: 'choosing_word' | 'drawing' | 'round_reveal';
  readonly difficulty: DrawGuessDifficulty | null;
  readonly wordCategory: string | null;
  readonly drawerMaxPoints: number;
  readonly maskedWord: string;
  readonly wordLength: number;
  readonly wordPartLengths: readonly number[];
  readonly revealedHintCount: number;
  readonly maxHints: number;
  readonly revealedAnswer: string | null;
  readonly scores: Readonly<Record<string, number>>;
  readonly turnPointsEarned: Readonly<Record<string, number>>;
  readonly turnHistory: readonly DrawGuessTurnSummary[];
  readonly guessedSides: readonly number[];
  readonly drawerAwardedPoints: number;
  readonly publicChat: readonly DrawGuessChatEntry[];
  readonly lastEventText: string;
}

export interface DrawAndGuessPrivateView {
  readonly role: 'drawer' | 'guesser';
  readonly secretWord?: string | null;
  readonly wordChoices?:
    readonly [DrawGuessWordOption, DrawGuessWordOption, DrawGuessWordOption] | null;
  readonly rerollsRemaining?: number;
  readonly hasGuessed?: boolean;
  readonly privateNotice: DrawGuessPrivateNotice | null;
}

export type DrawAndGuessTransitionResult =
  | {
      readonly ok: true;
      readonly nextState: DrawAndGuessAuthoritativeState;
      readonly finished: boolean;
      readonly outcome: 'side_win' | 'draw' | null;
      readonly winnerSideNo: number | null;
    }
  | {
      readonly ok: false;
      readonly reason: string;
    };

const MAX_PUBLIC_CHAT = 50;

function pushChat(
  state: DrawAndGuessAuthoritativeState,
  entry: Omit<DrawGuessChatEntry, 'id'>,
): { readonly publicChat: DrawGuessChatEntry[]; readonly chatSeq: number } {
  const nextSeq = state.chatSeq + 1;
  const next = [...state.publicChat, { ...entry, id: `c${nextSeq}` }];
  return {
    publicChat: next.length > MAX_PUBLIC_CHAT ? next.slice(next.length - MAX_PUBLIC_CHAT) : next,
    chatSeq: nextSeq,
  };
}

function enterDrawingPhase(
  state: DrawAndGuessAuthoritativeState,
  word: string,
  difficulty: DrawGuessDifficulty,
  category: string,
  nowMs: number,
): DrawAndGuessAuthoritativeState {
  const cleanWord = word.trim().replace(/\s+/g, ' ');
  const drawerMaxPoints = DRAWER_POINTS_BY_DIFFICULTY[difficulty];
  const hintOrder = buildHintRevealOrder(cleanWord, `${state.seed}:t${state.turnIndex}`);
  const maxHints = computeMaxHintsForWord(cleanWord);
  const norm = normalizeVietnameseGuess(cleanWord);
  const used = state.usedWordsNormalized.includes(norm)
    ? state.usedWordsNormalized
    : [...state.usedWordsNormalized, norm];
  const chat = pushChat(state, {
    sideNo: null,
    kind: 'system',
    text: `Bắt đầu vẽ! Mức độ ${DRAW_GUESS_DIFFICULTY_LABELS_VI[difficulty]} · ${category} (người vẽ tối đa ${drawerMaxPoints}đ).`,
  });

  return {
    ...state,
    phase: 'drawing',
    secretWord: cleanWord,
    difficulty,
    wordCategory: category,
    drawerMaxPoints,
    drawStartedAtMs: nowMs,
    hintOrder,
    maxHints,
    revealedIndices: [],
    guessedSides: [],
    turnPointsEarned: {},
    drawerAwardedPoints: 0,
    usedWordsNormalized: used,
    privateNotices: {},
    publicChat: chat.publicChat,
    chatSeq: chat.chatSeq,
    lastEventText: `Đang vẽ từ mức ${DRAW_GUESS_DIFFICULTY_LABELS_VI[difficulty]} · ${category} (${cleanWord.replace(/\s+/g, '').length} chữ cái)!`,
  };
}

function enterRevealPhase(
  state: DrawAndGuessAuthoritativeState,
  drawerPoints: number,
  reasonText: string,
): DrawAndGuessAuthoritativeState {
  const drawerKey = String(state.drawerSide);
  const nextScores = {
    ...state.scores,
    [drawerKey]: (state.scores[drawerKey] ?? 0) + drawerPoints,
  };
  const pointsBySide: Record<string, number> = {};
  for (let s = 1; s <= state.playerCount; s += 1) {
    const key = String(s);
    pointsBySide[key] = s === state.drawerSide ? drawerPoints : (state.turnPointsEarned[key] ?? 0);
  }
  const answer = state.secretWord ?? '';
  const summary: DrawGuessTurnSummary = {
    turnIndex: state.turnIndex,
    roundNumber: state.roundNumber,
    drawerSide: state.drawerSide,
    word: answer,
    difficulty: state.difficulty ?? 'easy',
    category: state.wordCategory ?? 'Từ điển · Cơ bản',
    drawerPoints,
    pointsBySide,
    reasonText,
  };
  const nextHistory = state.turnHistory.some((t) => t.turnIndex === state.turnIndex)
    ? state.turnHistory
    : [...state.turnHistory, summary];
  const chat = pushChat(state, {
    sideNo: null,
    kind: 'system',
    text: `${reasonText} Đáp án: "${answer}". Người vẽ nhận +${drawerPoints}đ!`,
  });

  return {
    ...state,
    phase: 'round_reveal',
    scores: nextScores,
    turnPointsEarned: pointsBySide,
    turnHistory: nextHistory,
    drawerAwardedPoints: drawerPoints,
    publicChat: chat.publicChat,
    chatSeq: chat.chatSeq,
    lastEventText: `${reasonText} Đáp án là "${answer}" (+${drawerPoints}đ cho người vẽ).`,
  };
}

export function createInitialDrawAndGuessState(
  playerCount: number,
  seed: string,
  rawConfig?: unknown,
  onlinePools: DrawGuessOnlineWordPools = {},
): DrawAndGuessAuthoritativeState {
  const safeCount = Math.min(10, Math.max(2, Math.floor(playerCount)));
  const cfg = DrawAndGuessConfigSchema.parse(rawConfig ?? {});
  const scores: Record<string, number> = {};
  for (let s = 1; s <= safeCount; s += 1) {
    scores[String(s)] = 0;
  }
  const choices = pickWordChoicesForTurn(`${seed}:turn:0:r0`, [], onlinePools);
  return {
    playerCount: safeCount,
    totalRounds: cfg.rounds,
    drawDurationSeconds: cfg.drawDurationSeconds,
    seed,
    roundNumber: 1,
    turnIndex: 0,
    drawerSide: 1,
    activeSide: 1,
    phase: 'choosing_word',
    wordChoices: choices,
    rerollsRemaining: 3,
    secretWord: null,
    difficulty: null,
    wordCategory: null,
    drawerMaxPoints: 100,
    drawStartedAtMs: null,
    hintOrder: [],
    maxHints: 0,
    revealedIndices: [],
    scores,
    turnPointsEarned: {},
    turnHistory: [],
    guessedSides: [],
    drawerAwardedPoints: 0,
    usedWordsNormalized: [],
    publicChat: [
      {
        id: 'c0',
        sideNo: null,
        kind: 'system',
        text: 'Chào mừng tới Vẽ & Đoán Từ! Vòng 1 bắt đầu — mời người vẽ chọn từ trong Từ điển hoặc Ca dao.',
      },
    ],
    privateNotices: {},
    chatSeq: 0,
    noticeSeq: 0,
    lastEventText: 'Đang chờ người vẽ chọn từ khóa (Dễ 100đ · Trung bình 125đ · Khó 150đ).',
  };
}

export function applyDrawAndGuessAction(
  state: DrawAndGuessAuthoritativeState,
  actorSideNo: number,
  rawAction: unknown,
  nowMs: number,
  onlinePools: DrawGuessOnlineWordPools = {},
): DrawAndGuessTransitionResult {
  const parsed = DrawAndGuessActionSchema.safeParse(rawAction);
  if (!parsed.success) {
    return { ok: false, reason: 'Thao tác không hợp lệ.' };
  }
  const action = parsed.data;

  if (action.type === 'choose_word') {
    if (state.phase !== 'choosing_word') {
      return { ok: false, reason: 'Đã qua bước chọn từ.' };
    }
    if (actorSideNo !== state.drawerSide) {
      return { ok: false, reason: 'Chỉ người vẽ lượt này mới được chọn từ.' };
    }
    const chosen = state.wordChoices[action.choiceIndex];
    if (!chosen) {
      return { ok: false, reason: 'Lựa chọn từ không hợp lệ.' };
    }
    return {
      ok: true,
      finished: false,
      outcome: null,
      winnerSideNo: null,
      nextState: enterDrawingPhase(state, chosen.word, chosen.difficulty, chosen.category, nowMs),
    };
  }

  if (action.type === 'reroll_words') {
    if (state.phase !== 'choosing_word') {
      return { ok: false, reason: 'Chỉ được đổi từ trước khi bắt đầu vẽ.' };
    }
    if (actorSideNo !== state.drawerSide) {
      return { ok: false, reason: 'Chỉ người vẽ mới được đổi từ.' };
    }
    if (state.rerollsRemaining <= 0) {
      return { ok: false, reason: 'Bạn đã hết lượt đổi từ ở lượt này.' };
    }
    const nextRerolls = state.rerollsRemaining - 1;
    const currentNorms = state.wordChoices.map((c) => normalizeVietnameseGuess(c.word));
    const fresh = pickWordChoicesForTurn(
      `${state.seed}:turn:${state.turnIndex}:reroll:${nextRerolls}`,
      [...state.usedWordsNormalized, ...currentNorms],
      onlinePools,
    );
    return {
      ok: true,
      finished: false,
      outcome: null,
      winnerSideNo: null,
      nextState: {
        ...state,
        wordChoices: fresh,
        rerollsRemaining: nextRerolls,
        lastEventText: `Người vẽ vừa đổi 3 từ khóa mới (còn ${nextRerolls} lần đổi).`,
      },
    };
  }

  if (action.type === 'submit_guess') {
    if (state.phase !== 'drawing' || !state.secretWord) {
      return { ok: false, reason: 'Hiện chưa tới lúc đoán từ.' };
    }
    const guessText = action.text.trim();
    if (!guessText) {
      return { ok: false, reason: 'Hãy nhập câu trả lời của bạn.' };
    }

    const matchKind = classifyVietnameseGuess(guessText, state.secretWord);
    const actorKey = String(actorSideNo);
    const alreadyGuessed = state.guessedSides.includes(actorSideNo);

    // Drawer or already-correct guesser cannot leak the answer or close guess into public chat
    if (actorSideNo === state.drawerSide || alreadyGuessed) {
      if (matchKind === 'exact' || matchKind === 'close') {
        const nextNoticeSeq = state.noticeSeq + 1;
        return {
          ok: true,
          finished: false,
          outcome: null,
          winnerSideNo: null,
          nextState: {
            ...state,
            noticeSeq: nextNoticeSeq,
            privateNotices: {
              ...state.privateNotices,
              [actorKey]: {
                seq: nextNoticeSeq,
                kind: 'info',
                text: 'Không được tiết lộ đáp án lên khung chat chung nhé!',
              },
            },
          },
        };
      }
      const chat = pushChat(state, {
        sideNo: actorSideNo,
        kind: 'chat',
        text: guessText,
      });
      return {
        ok: true,
        finished: false,
        outcome: null,
        winnerSideNo: null,
        nextState: {
          ...state,
          publicChat: chat.publicChat,
          chatSeq: chat.chatSeq,
        },
      };
    }

    // Active guesser: CLOSE guess -> private feedback ONLY, never pushed to publicChat!
    if (matchKind === 'close') {
      const nextNoticeSeq = state.noticeSeq + 1;
      return {
        ok: true,
        finished: false,
        outcome: null,
        winnerSideNo: null,
        nextState: {
          ...state,
          noticeSeq: nextNoticeSeq,
          privateNotices: {
            ...state.privateNotices,
            [actorKey]: {
              seq: nextNoticeSeq,
              kind: 'close',
              text: '🔥 Rất gần đúng rồi! Thử sửa lại chút nữa nhé (tin nhắn này chỉ mình bạn thấy).',
            },
          },
        },
      };
    }

    // Active guesser: EXACT match (diacritic-free supported!)
    if (matchKind === 'exact') {
      const totalMs = state.drawDurationSeconds * 1000;
      const elapsedMs = Math.max(0, nowMs - (state.drawStartedAtMs ?? nowMs));
      const remainingRatio = Math.max(0, Math.min(1, (totalMs - elapsedMs) / totalMs));
      const guessRank = state.guessedSides.length + 1;
      const rankBonus = guessRank === 1 ? 20 : guessRank === 2 ? 10 : 0;
      const points = Math.round(30 + state.drawerMaxPoints * remainingRatio) + rankBonus;

      const nextGuessedSides = [...state.guessedSides, actorSideNo];
      const nextScores = {
        ...state.scores,
        [actorKey]: (state.scores[actorKey] ?? 0) + points,
      };
      const nextTurnPts = {
        ...state.turnPointsEarned,
        [actorKey]: points,
      };
      const nextNotices = { ...state.privateNotices };
      delete nextNotices[actorKey];

      const chat = pushChat(state, {
        sideNo: actorSideNo,
        kind: 'correct',
        text: `đã đoán đúng! (+${points}đ)`,
        pointsAwarded: points,
      });

      const updated: DrawAndGuessAuthoritativeState = {
        ...state,
        scores: nextScores,
        turnPointsEarned: nextTurnPts,
        guessedSides: nextGuessedSides,
        privateNotices: nextNotices,
        publicChat: chat.publicChat,
        chatSeq: chat.chatSeq,
        lastEventText: `Đã có ${nextGuessedSides.length}/${state.playerCount - 1} người đoán đúng!`,
      };

      // If EVERY guesser solved the word -> drawer earns FULL 100 / 125 / 150 points!
      if (nextGuessedSides.length >= Math.max(1, state.playerCount - 1)) {
        return {
          ok: true,
          finished: false,
          outcome: null,
          winnerSideNo: null,
          nextState: enterRevealPhase(
            updated,
            state.drawerMaxPoints,
            'Tất cả mọi người đều đã đoán đúng!',
          ),
        };
      }

      return {
        ok: true,
        finished: false,
        outcome: null,
        winnerSideNo: null,
        nextState: updated,
      };
    }

    // Regular miss -> visible in public chat
    const chat = pushChat(state, {
      sideNo: actorSideNo,
      kind: 'chat',
      text: guessText,
    });
    return {
      ok: true,
      finished: false,
      outcome: null,
      winnerSideNo: null,
      nextState: {
        ...state,
        publicChat: chat.publicChat,
        chatSeq: chat.chatSeq,
      },
    };
  }

  // Server-only: reveal next gradual hint (never exceeds 2-3 letters / never reveals full word)
  if (action.type === 'reveal_hint') {
    if (state.phase !== 'drawing' || state.revealedIndices.length >= state.maxHints) {
      return { ok: true, finished: false, outcome: null, winnerSideNo: null, nextState: state };
    }
    const nextIdx = state.hintOrder[state.revealedIndices.length];
    if (nextIdx === undefined) {
      return { ok: true, finished: false, outcome: null, winnerSideNo: null, nextState: state };
    }
    return {
      ok: true,
      finished: false,
      outcome: null,
      winnerSideNo: null,
      nextState: {
        ...state,
        revealedIndices: [...state.revealedIndices, nextIdx],
      },
    };
  }

  // Server-only: advance_phase (timer expiry handler)
  if (state.phase === 'choosing_word') {
    return {
      ok: true,
      finished: false,
      outcome: null,
      winnerSideNo: null,
      nextState: enterDrawingPhase(
        state,
        state.wordChoices[0].word,
        state.wordChoices[0].difficulty,
        state.wordChoices[0].category,
        nowMs,
      ),
    };
  }

  if (state.phase === 'drawing') {
    const guessersCount = Math.max(1, state.playerCount - 1);
    const drawerPoints =
      state.guessedSides.length === 0
        ? 0
        : Math.round(state.drawerMaxPoints * (state.guessedSides.length / guessersCount));
    return {
      ok: true,
      finished: false,
      outcome: null,
      winnerSideNo: null,
      nextState: enterRevealPhase(state, drawerPoints, 'Hết giờ vẽ!'),
    };
  }

  // phase === 'round_reveal' -> next drawer turn or finish match
  const nextTurnIndex = state.turnIndex + 1;
  const totalTurns = state.totalRounds * state.playerCount;
  if (nextTurnIndex >= totalTurns) {
    let bestScore = -1;
    let bestSides: number[] = [];
    for (let s = 1; s <= state.playerCount; s += 1) {
      const sc = state.scores[String(s)] ?? 0;
      if (sc > bestScore) {
        bestScore = sc;
        bestSides = [s];
      } else if (sc === bestScore) {
        bestSides.push(s);
      }
    }
    const isDraw = bestSides.length !== 1;
    return {
      ok: true,
      finished: true,
      outcome: isDraw ? 'draw' : 'side_win',
      winnerSideNo: isDraw ? null : (bestSides[0] ?? 1),
      nextState: {
        ...state,
        lastEventText: isDraw
          ? 'Trận đấu kết thúc với tỉ số hòa đầy kịch tính!'
          : 'Trận đấu Vẽ & Đoán Từ đã kết thúc!',
      },
    };
  }

  const nextDrawerSide = (nextTurnIndex % state.playerCount) + 1;
  const nextRoundNumber = Math.floor(nextTurnIndex / state.playerCount) + 1;
  const freshChoices = pickWordChoicesForTurn(
    `${state.seed}:turn:${nextTurnIndex}:r0`,
    state.usedWordsNormalized,
    onlinePools,
  );
  const chat = pushChat(state, {
    sideNo: null,
    kind: 'system',
    text: `Lượt mới (Vòng ${nextRoundNumber}/${state.totalRounds}) — đang chờ người vẽ chọn từ!`,
  });

  return {
    ok: true,
    finished: false,
    outcome: null,
    winnerSideNo: null,
    nextState: {
      ...state,
      roundNumber: nextRoundNumber,
      turnIndex: nextTurnIndex,
      drawerSide: nextDrawerSide,
      activeSide: nextDrawerSide,
      phase: 'choosing_word',
      wordChoices: freshChoices,
      rerollsRemaining: 3,
      secretWord: null,
      difficulty: null,
      wordCategory: null,
      drawerMaxPoints: 100,
      drawStartedAtMs: null,
      hintOrder: [],
      maxHints: 0,
      revealedIndices: [],
      turnPointsEarned: {},
      guessedSides: [],
      drawerAwardedPoints: 0,
      privateNotices: {},
      publicChat: chat.publicChat,
      chatSeq: chat.chatSeq,
      lastEventText: `Vòng ${nextRoundNumber}/${state.totalRounds}: Đang chờ người vẽ chọn từ khóa...`,
    },
  };
}

export function projectDrawGuessPublicState(
  state: DrawAndGuessAuthoritativeState,
): DrawAndGuessPublicState {
  const word = state.secretWord ?? '';
  const wordPartLengths = word ? word.split(' ').map((part) => Array.from(part).length) : [];
  const wordLength = word ? Array.from(word).filter((ch) => ch !== ' ').length : 0;

  return {
    playerCount: state.playerCount,
    totalRounds: state.totalRounds,
    drawDurationSeconds: state.drawDurationSeconds,
    roundNumber: state.roundNumber,
    turnIndex: state.turnIndex,
    drawerSide: state.drawerSide,
    activeSide: state.activeSide,
    phase: state.phase,
    difficulty: state.difficulty,
    wordCategory: state.wordCategory ?? null,
    drawerMaxPoints: state.drawerMaxPoints,
    maskedWord:
      state.phase === 'round_reveal'
        ? word
        : word
          ? formatMaskedWord(word, state.revealedIndices)
          : '',
    wordLength,
    wordPartLengths,
    revealedHintCount: state.revealedIndices.length,
    maxHints: state.maxHints,
    revealedAnswer: state.phase === 'round_reveal' ? state.secretWord : null,
    scores: state.scores,
    turnPointsEarned: state.turnPointsEarned,
    turnHistory: state.turnHistory ?? [],
    guessedSides: state.guessedSides,
    drawerAwardedPoints: state.drawerAwardedPoints,
    publicChat: state.publicChat,
    lastEventText: state.lastEventText,
  };
}

export function projectDrawGuessPrivateView(
  state: DrawAndGuessAuthoritativeState,
  viewerSideNo: number | null,
): DrawAndGuessPrivateView | null {
  if (viewerSideNo === null || viewerSideNo < 1 || viewerSideNo > state.playerCount) {
    return null;
  }
  const notice = state.privateNotices[String(viewerSideNo)] ?? null;
  if (viewerSideNo === state.drawerSide) {
    return {
      role: 'drawer',
      secretWord: state.secretWord,
      wordChoices: state.phase === 'choosing_word' ? state.wordChoices : null,
      rerollsRemaining: state.rerollsRemaining,
      privateNotice: notice,
    };
  }
  return {
    role: 'guesser',
    hasGuessed: state.guessedSides.includes(viewerSideNo),
    privateNotice: notice,
  };
}

const BOT_WRONG_GUESSES: readonly string[] = [
  'cái bàn',
  'con mèo',
  'xe đạp',
  'quả táo',
  'đám mây',
  'con vịt',
];

export function chooseDrawGuessBotAction(
  state: DrawAndGuessAuthoritativeState,
  botSideNo: number,
  nowMs: number,
): Record<string, unknown> | null {
  if (state.phase === 'choosing_word' && botSideNo === state.drawerSide) {
    const choiceIndex = (state.turnIndex + botSideNo) % 3;
    return { type: 'choose_word', choiceIndex };
  }
  if (state.phase === 'drawing' && botSideNo !== state.drawerSide && state.secretWord) {
    if (state.guessedSides.includes(botSideNo)) return null;
    const totalMs = state.drawDurationSeconds * 1000;
    const elapsedMs = Math.max(0, nowMs - (state.drawStartedAtMs ?? nowMs));
    const ratio = elapsedMs / totalMs;
    const stagger = (botSideNo % 3) * 0.08;
    const hasWrongChat = state.publicChat.some((c) => c.sideNo === botSideNo && c.kind === 'chat');
    if (!hasWrongChat && ratio >= 0.25 + stagger && ratio < 0.52 + stagger) {
      const wrong = BOT_WRONG_GUESSES[(state.turnIndex + botSideNo) % BOT_WRONG_GUESSES.length]!;
      if (classifyVietnameseGuess(wrong, state.secretWord) === 'miss') {
        return { type: 'submit_guess', text: wrong };
      }
    }
    if (ratio >= 0.58 + stagger) {
      return { type: 'submit_guess', text: state.secretWord };
    }
  }
  return null;
}
