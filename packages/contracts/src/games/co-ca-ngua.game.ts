import { z } from 'zod';

export const CO_CA_NGUA_COLORS = ['red', 'blue', 'yellow', 'green'] as const;
export const CoCaNguaColorSchema = z.enum(CO_CA_NGUA_COLORS);
export type CoCaNguaColor = z.infer<typeof CoCaNguaColorSchema>;

export const CO_CA_NGUA_COLOR_LABELS_VI: Readonly<Record<CoCaNguaColor, string>> = {
  red: 'Đỏ',
  blue: 'Xanh Dương',
  yellow: 'Vàng',
  green: 'Xanh Lá',
};

export const CO_CA_NGUA_COLOR_OFFSETS: Readonly<Record<CoCaNguaColor, number>> = {
  red: 0,
  blue: 14,
  yellow: 28,
  green: 42,
};

export const TRACK_LEN = 56;
export const HOME_START_PROGRESS = 56;
export const HOME_SLOTS = 6;
export const MAX_HOME_PROGRESS = HOME_START_PROGRESS + HOME_SLOTS - 1; // 61 (ô đích số 6)

/**
 * 56 outer-track cells going counter-clockwise on a 15×15 Vietnamese cross board.
 * Index 0  = Red spawn (0,6)    | Index 13 = Blue entrance (7,0)
 * Index 14 = Blue spawn (8,0)   | Index 27 = Yellow entrance (14,7)
 * Index 28 = Yellow spawn (14,8)| Index 41 = Green entrance (7,14)
 * Index 42 = Green spawn (6,14) | Index 55 = Red entrance (0,7)
 */
export const CO_CA_NGUA_RING_COORDS: readonly (readonly [number, number])[] = [
  // 0..13 (Red spawn -> Blue entrance)
  [0, 6],
  [1, 6],
  [2, 6],
  [3, 6],
  [4, 6],
  [5, 6],
  [6, 6],
  [6, 5],
  [6, 4],
  [6, 3],
  [6, 2],
  [6, 1],
  [6, 0],
  [7, 0],
  // 14..27 (Blue spawn -> Yellow entrance)
  [8, 0],
  [8, 1],
  [8, 2],
  [8, 3],
  [8, 4],
  [8, 5],
  [8, 6],
  [9, 6],
  [10, 6],
  [11, 6],
  [12, 6],
  [13, 6],
  [14, 6],
  [14, 7],
  // 28..41 (Yellow spawn -> Green entrance)
  [14, 8],
  [13, 8],
  [12, 8],
  [11, 8],
  [10, 8],
  [9, 8],
  [8, 8],
  [8, 9],
  [8, 10],
  [8, 11],
  [8, 12],
  [8, 13],
  [8, 14],
  [7, 14],
  // 42..55 (Green spawn -> Red entrance)
  [6, 14],
  [6, 13],
  [6, 12],
  [6, 11],
  [6, 10],
  [6, 9],
  [6, 8],
  [5, 8],
  [4, 8],
  [3, 8],
  [2, 8],
  [1, 8],
  [0, 8],
  [0, 7],
];

/**
 * 6 numbered Home Goal ladder slots (1..6) for each color, climbing toward center (7,7).
 */
export const CO_CA_NGUA_HOME_COORDS: Readonly<
  Record<CoCaNguaColor, readonly (readonly [number, number])[]>
> = {
  red: [
    [1, 7],
    [2, 7],
    [3, 7],
    [4, 7],
    [5, 7],
    [6, 7],
  ],
  blue: [
    [7, 1],
    [7, 2],
    [7, 3],
    [7, 4],
    [7, 5],
    [7, 6],
  ],
  yellow: [
    [13, 7],
    [12, 7],
    [11, 7],
    [10, 7],
    [9, 7],
    [8, 7],
  ],
  green: [
    [7, 13],
    [7, 12],
    [7, 11],
    [7, 10],
    [7, 9],
    [7, 8],
  ],
};

export const CoCaNguaConfigSchema = z.object({
  horsesPerPlayer: z.number().int().min(1).max(4).default(4),
});
export type CoCaNguaConfig = z.infer<typeof CoCaNguaConfigSchema>;

export const CoCaNguaActionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('choose_color'),
    color: CoCaNguaColorSchema,
  }),
  z.object({
    type: z.literal('roll_dice'),
  }),
  z.object({
    type: z.literal('move_token'),
    tokenIndex: z.number().int().min(0).max(3),
  }),
]);
export type CoCaNguaAction = z.infer<typeof CoCaNguaActionSchema>;

export interface CoCaNguaPlayerBoard {
  readonly sideNo: number;
  readonly color: CoCaNguaColor | null;
  readonly startOffset: number | null;
  /**
   * Progress of each horse:
   * -1 = In Stable (Chuồng xuất phát)
   * 0..55 = On outer 56-cell CCW ring; absolute cell = (startOffset + progress) % 56
   *   - 0 = spawn gate of own color
   *   - 55 = entrance cell directly in front of own home ladder
   * 56..61 = Safe inside Home Goal ladder slots 1..6 (progress - 55 = slot number)
   */
  readonly horses: readonly number[];
}

export interface CoCaNguaPublicState {
  readonly playerCount: number;
  readonly horsesPerPlayer: number;
  readonly trackLength: number;
  readonly homeSlots: number;
  readonly minWinningHomeProgress: number;
  readonly availableColors: readonly CoCaNguaColor[];
  readonly activeSide: number;
  readonly phase: 'choose_color' | 'need_roll' | 'need_move';
  readonly lastDice: number | null;
  readonly consecutiveBonuses: number;
  readonly validTokens: readonly number[];
  readonly players: readonly CoCaNguaPlayerBoard[];
  readonly turnCount: number;
  readonly lastEventText: string;
}

export type CoCaNguaTransitionResult =
  | {
      readonly ok: true;
      readonly nextState: CoCaNguaPublicState;
      readonly finished: boolean;
      readonly outcome: 'side_win' | null;
      readonly winnerSideNo: number | null;
    }
  | {
      readonly ok: false;
      readonly reason: string;
    };

export function toRingIndex(startOffset: number | null, progress: number): number | null {
  if (startOffset === null || progress < 0 || progress >= TRACK_LEN) {
    return null;
  }
  return (startOffset + progress) % TRACK_LEN;
}

export function chooseCoCaNguaOppositeColor(
  takenColors: readonly CoCaNguaColor[],
  availableColors: readonly CoCaNguaColor[],
): CoCaNguaColor {
  const oppositeMap: Readonly<Record<CoCaNguaColor, CoCaNguaColor>> = {
    red: 'yellow',
    yellow: 'red',
    blue: 'green',
    green: 'blue',
  };
  const firstTaken = takenColors[0];
  if (firstTaken) {
    const opp = oppositeMap[firstTaken];
    if (availableColors.includes(opp)) {
      return opp;
    }
  }
  return availableColors[0] ?? 'red';
}

export function createInitialCoCaNguaState(
  playerCount: number,
  rawConfig?: unknown,
): CoCaNguaPublicState {
  const safeCount = Math.min(4, Math.max(2, Math.floor(playerCount)));
  const cfg = CoCaNguaConfigSchema.parse(rawConfig ?? {});
  const players: CoCaNguaPlayerBoard[] = [];

  for (let sideNo = 1; sideNo <= safeCount; sideNo += 1) {
    players.push({
      sideNo,
      color: null,
      startOffset: null,
      horses: new Array<number>(cfg.horsesPerPlayer).fill(-1),
    });
  }

  return {
    playerCount: safeCount,
    horsesPerPlayer: cfg.horsesPerPlayer,
    trackLength: TRACK_LEN,
    homeSlots: HOME_SLOTS,
    minWinningHomeProgress: HOME_START_PROGRESS + (HOME_SLOTS - cfg.horsesPerPlayer),
    availableColors: [...CO_CA_NGUA_COLORS],
    activeSide: 1,
    phase: 'choose_color',
    lastDice: null,
    consecutiveBonuses: 0,
    validTokens: [],
    players,
    turnCount: 0,
    lastEventText: 'Mời người chơi chọn 1 trong 4 chuồng màu (Đỏ, Xanh Dương, Vàng, Xanh Lá)!',
  };
}

function isRingCellOccupiedByAny(
  state: CoCaNguaPublicState,
  ringCell: number,
  ignoreSideNo: number,
  ignoreTokenIdx: number,
): boolean {
  for (const p of state.players) {
    if (p.startOffset === null) continue;
    for (let i = 0; i < p.horses.length; i += 1) {
      if (p.sideNo === ignoreSideNo && i === ignoreTokenIdx) continue;
      if (toRingIndex(p.startOffset, p.horses[i]!) === ringCell) {
        return true;
      }
    }
  }
  return false;
}

function hasOwnHorseInRange(
  horses: readonly number[],
  excludeIdx: number,
  fromInclusive: number,
  toInclusive: number,
): boolean {
  for (let i = 0; i < horses.length; i += 1) {
    if (i === excludeIdx) continue;
    const h = horses[i]!;
    if (h >= fromInclusive && h <= toInclusive) {
      return true;
    }
  }
  return false;
}

function computeValidTokensForDice(
  state: CoCaNguaPublicState,
  sideNo: number,
  dice: number,
): number[] {
  const me = state.players.find((p) => p.sideNo === sideNo);
  if (!me || me.startOffset === null) {
    return [];
  }

  const entranceProg = TRACK_LEN - 1; // 55
  const valid: number[] = [];

  for (let idx = 0; idx < me.horses.length; idx += 1) {
    const prog = me.horses[idx]!;

    // Case 1: In stable (-1) — needs 1 or 6 to deploy to spawn cell (prog = 0)
    if (prog === -1) {
      if (dice === 1 || dice === 6) {
        const spawnRing = toRingIndex(me.startOffset, 0)!;
        const blockedByOwn = me.horses.some(
          (otherProg, otherIdx) =>
            otherIdx !== idx && toRingIndex(me.startOffset, otherProg) === spawnRing,
        );
        if (!blockedByOwn) {
          valid.push(idx);
        }
      }
      continue;
    }

    // Case 2: Already inside Home Goal ladder (56..61) — cannot jump over own horse or exceed 61
    if (prog >= HOME_START_PROGRESS) {
      const targetHome = prog + dice;
      if (
        targetHome <= MAX_HOME_PROGRESS &&
        !hasOwnHorseInRange(me.horses, idx, prog + 1, targetHome)
      ) {
        valid.push(idx);
      }
      continue;
    }

    // Case 3: Standing at own Home Entrance cell (prog = 55) — roll d climbs straight to slot d (55 + d)
    if (prog === entranceProg) {
      const targetHome = entranceProg + dice; // 56..61 (slots 1..6)
      if (
        targetHome <= MAX_HOME_PROGRESS &&
        !hasOwnHorseInRange(me.horses, idx, HOME_START_PROGRESS, targetHome)
      ) {
        valid.push(idx);
      }
      continue;
    }

    // Case 4: On outer track (0..54) — cannot overshoot entrance (55) and cannot jump over ANY horse
    const nextProg = prog + dice;
    if (nextProg > entranceProg) {
      continue;
    }

    let blockedIntermediate = false;
    for (let step = 1; step < dice; step += 1) {
      const midRing = toRingIndex(me.startOffset, prog + step)!;
      if (isRingCellOccupiedByAny(state, midRing, sideNo, idx)) {
        blockedIntermediate = true;
        break;
      }
    }
    if (blockedIntermediate) {
      continue;
    }

    const destRing = toRingIndex(me.startOffset, nextProg)!;
    const blockedByOwnAtDest = me.horses.some(
      (otherProg, otherIdx) =>
        otherIdx !== idx && toRingIndex(me.startOffset, otherProg) === destRing,
    );
    if (!blockedByOwnAtDest) {
      valid.push(idx);
    }
  }

  return valid;
}

export function applyCoCaNguaAction(
  state: CoCaNguaPublicState,
  sideNo: number,
  rawAction: unknown,
  serverRolledDice?: number,
): CoCaNguaTransitionResult {
  if (sideNo !== state.activeSide) {
    return { ok: false, reason: 'Chưa tới lượt của bạn.' };
  }

  const parsed = CoCaNguaActionSchema.safeParse(rawAction);
  if (!parsed.success) {
    return { ok: false, reason: 'Thao tác không hợp lệ.' };
  }

  const action = parsed.data;

  // Phase 0: Choose 1 of the 4 colored stables
  if (action.type === 'choose_color') {
    if (state.phase !== 'choose_color') {
      return { ok: false, reason: 'Đã qua bước chọn màu chuồng ngựa.' };
    }
    if (!state.availableColors.includes(action.color)) {
      return { ok: false, reason: 'Chuồng màu này đã có người chọn rồi, hãy chọn màu khác nhé!' };
    }

    const updatedPlayers = state.players.map((p) =>
      p.sideNo === sideNo
        ? {
            ...p,
            color: action.color,
            startOffset: CO_CA_NGUA_COLOR_OFFSETS[action.color],
          }
        : p,
    );
    const nextAvailable = state.availableColors.filter((c) => c !== action.color);
    const allChosen = updatedPlayers.every((p) => p.color !== null);
    const label = CO_CA_NGUA_COLOR_LABELS_VI[action.color];

    return {
      ok: true,
      finished: false,
      outcome: null,
      winnerSideNo: null,
      nextState: {
        ...state,
        players: updatedPlayers,
        availableColors: nextAvailable,
        activeSide: allChosen ? 1 : sideNo + 1,
        phase: allChosen ? 'need_roll' : 'choose_color',
        lastEventText: allChosen
          ? `Đã chọn đủ chuồng ${label}! Bắt đầu tung xúc xắc (ra 1 hoặc 6 để xuất chuồng).`
          : `Đã chọn chuồng màu ${label}! Mời người tiếp theo chọn màu chuồng.`,
      },
    };
  }

  if (state.phase === 'choose_color') {
    return { ok: false, reason: 'Hãy chọn màu chuồng xuất ngựa trước khi tung xúc xắc.' };
  }

  if (action.type === 'roll_dice') {
    if (state.phase !== 'need_roll') {
      return { ok: false, reason: 'Bạn đã tung xúc xắc rồi — hãy bấm chọn ngựa để đi!' };
    }
    const dice =
      typeof serverRolledDice === 'number' && serverRolledDice >= 1 && serverRolledDice <= 6
        ? Math.floor(serverRolledDice)
        : 1;

    const validTokens = computeValidTokensForDice(state, sideNo, dice);

    if (validTokens.length === 0) {
      const canBonusReroll = (dice === 1 || dice === 6) && state.consecutiveBonuses < 2;
      const nextSide = canBonusReroll ? sideNo : (sideNo % state.playerCount) + 1;
      return {
        ok: true,
        finished: false,
        outcome: null,
        winnerSideNo: null,
        nextState: {
          ...state,
          activeSide: nextSide,
          phase: 'need_roll',
          lastDice: dice,
          consecutiveBonuses: canBonusReroll ? state.consecutiveBonuses + 1 : 0,
          validTokens: [],
          turnCount: state.turnCount + 1,
          lastEventText: canBonusReroll
            ? `Tung được ${dice} điểm — không có nước đi nhưng được tung thêm lượt!`
            : `Tung được ${dice} điểm — chưa có ngựa đi được, chuyển lượt!`,
        },
      };
    }

    return {
      ok: true,
      finished: false,
      outcome: null,
      winnerSideNo: null,
      nextState: {
        ...state,
        phase: 'need_move',
        lastDice: dice,
        validTokens,
        lastEventText: `Tung được ${dice} điểm! Hãy chạm vào ngựa sáng đèn để đi.`,
      },
    };
  }

  // action.type === 'move_token'
  if (state.phase !== 'need_move' || state.lastDice === null) {
    return { ok: false, reason: 'Hãy bấm Tung Xúc Xắc trước khi chọn ngựa.' };
  }

  if (!state.validTokens.includes(action.tokenIndex)) {
    return { ok: false, reason: 'Ngựa này hiện không thể đi với số điểm xúc xắc vừa tung.' };
  }

  const dice = state.lastDice;
  const me = state.players.find((p) => p.sideNo === sideNo)!;
  const currentProg = me.horses[action.tokenIndex]!;
  const nextProg = currentProg === -1 ? 0 : currentProg + dice;
  const destRing = toRingIndex(me.startOffset, nextProg);

  let kickedEnemy = false;
  const updatedPlayers: CoCaNguaPlayerBoard[] = state.players.map((p) => {
    if (p.sideNo === sideNo) {
      const nextHorses = [...p.horses];
      nextHorses[action.tokenIndex] = nextProg;
      return { ...p, horses: nextHorses };
    }

    if (destRing !== null) {
      const nextEnemyHorses = p.horses.map((enemyProg) => {
        if (toRingIndex(p.startOffset, enemyProg) === destRing) {
          kickedEnemy = true;
          return -1;
        }
        return enemyProg;
      });
      return { ...p, horses: nextEnemyHorses };
    }

    return p;
  });

  const updatedMe = updatedPlayers.find((p) => p.sideNo === sideNo)!;
  const allHome = updatedMe.horses.every((h) => h >= state.minWinningHomeProgress);

  if (allHome) {
    return {
      ok: true,
      finished: true,
      outcome: 'side_win',
      winnerSideNo: sideNo,
      nextState: {
        ...state,
        players: updatedPlayers,
        phase: 'need_roll',
        validTokens: [],
        turnCount: state.turnCount + 1,
        lastEventText: `Tất cả ${state.horsesPerPlayer} ngựa đã lên đúng các ô cao nhất trong Chuồng Đích — Chiến thắng tuyệt đối!`,
      },
    };
  }

  const earnedBonusTurn = (dice === 1 || dice === 6 || kickedEnemy) && state.consecutiveBonuses < 2;
  const nextSide = earnedBonusTurn ? sideNo : (sideNo % state.playerCount) + 1;

  let eventMsg =
    currentProg === -1
      ? 'Xuất chuồng ngựa mới thành công!'
      : currentProg === TRACK_LEN - 1
        ? `Lên chuồng đích ô số ${nextProg - HOME_START_PROGRESS + 1}!`
        : nextProg >= HOME_START_PROGRESS
          ? `Tiến lên ô chuồng đích số ${nextProg - HOME_START_PROGRESS + 1}!`
          : `Ngựa tiến thêm ${dice} bước.`;

  if (kickedEnemy) {
    eventMsg = earnedBonusTurn
      ? 'Đá văng ngựa đối phương về chuồng! Được thưởng thêm lượt tung!'
      : 'Đá văng ngựa đối phương về chuồng! (Đã đạt tối đa lượt thưởng, chuyển lượt!)';
  } else if (earnedBonusTurn) {
    eventMsg += ` Tung được ${dice} điểm nên được thưởng thêm lượt!`;
  }

  return {
    ok: true,
    finished: false,
    outcome: null,
    winnerSideNo: null,
    nextState: {
      ...state,
      players: updatedPlayers,
      activeSide: nextSide,
      phase: 'need_roll',
      consecutiveBonuses: earnedBonusTurn ? state.consecutiveBonuses + 1 : 0,
      validTokens: [],
      turnCount: state.turnCount + 1,
      lastEventText: eventMsg,
    },
  };
}
