import { z } from 'zod';

export const CoCaNguaConfigSchema = z.object({
  horsesPerPlayer: z.number().int().min(1).max(4).default(2),
});
export type CoCaNguaConfig = z.infer<typeof CoCaNguaConfigSchema>;

export const CoCaNguaActionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('roll_dice'),
  }),
  z.object({
    type: z.literal('move_token'),
    tokenIndex: z.number().int().min(0).max(3),
  }),
]);
export type CoCaNguaAction = z.infer<typeof CoCaNguaActionSchema>;

export const TRACK_LEN = 28;
export const HOME_START_PROGRESS = 28;

export interface CoCaNguaPlayerBoard {
  readonly sideNo: number;
  readonly startOffset: number;
  /**
   * Progress of each horse:
   * -1 = In Stable (Chuồng xuất phát)
   * 0..27 = On outer 28-cell track; absolute ring cell = (startOffset + progress) % 28
   * 28..(28 + horsesPerPlayer - 1) = Safe inside Home Goal (Chuồng đích)
   */
  readonly horses: readonly number[];
}

export interface CoCaNguaPublicState {
  readonly playerCount: number;
  readonly horsesPerPlayer: number;
  readonly trackLength: number;
  readonly activeSide: number;
  readonly phase: 'need_roll' | 'need_move';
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

export function getStartOffsetForSide(sideNo: number, playerCount: number): number {
  if (playerCount === 2) {
    return sideNo === 1 ? 0 : 14;
  }
  return ((sideNo - 1) * 7) % TRACK_LEN;
}

export function toRingIndex(startOffset: number, progress: number): number | null {
  if (progress < 0 || progress >= TRACK_LEN) {
    return null;
  }
  return (startOffset + progress) % TRACK_LEN;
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
      startOffset: getStartOffsetForSide(sideNo, safeCount),
      horses: new Array<number>(cfg.horsesPerPlayer).fill(-1),
    });
  }

  return {
    playerCount: safeCount,
    horsesPerPlayer: cfg.horsesPerPlayer,
    trackLength: TRACK_LEN,
    activeSide: 1,
    phase: 'need_roll',
    lastDice: null,
    consecutiveBonuses: 0,
    validTokens: [],
    players,
    turnCount: 0,
    lastEventText: 'Bắt đầu ván mới! Ra 1 hoặc 6 để xuất chuồng ngựa.',
  };
}

export function computeValidTokensForDice(
  state: CoCaNguaPublicState,
  sideNo: number,
  dice: number,
): number[] {
  const me = state.players.find((p) => p.sideNo === sideNo);
  if (!me) {
    return [];
  }

  const maxGoalProgress = HOME_START_PROGRESS + state.horsesPerPlayer - 1;
  const valid: number[] = [];

  for (let idx = 0; idx < me.horses.length; idx += 1) {
    const prog = me.horses[idx]!;

    // Already safe inside Home Goal and cannot advance further if at top slot
    if (prog >= HOME_START_PROGRESS) {
      const targetHome = prog + dice;
      if (targetHome <= maxGoalProgress && !me.horses.includes(targetHome)) {
        valid.push(idx);
      }
      continue;
    }

    // In stable: needs 1 or 6 to deploy to progress = 0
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

    // On outer track (0..27)
    const nextProg = prog + dice;
    if (nextProg < HOME_START_PROGRESS) {
      const destRing = toRingIndex(me.startOffset, nextProg)!;
      const blockedByOwn = me.horses.some(
        (otherProg, otherIdx) =>
          otherIdx !== idx && toRingIndex(me.startOffset, otherProg) === destRing,
      );
      if (!blockedByOwn) {
        valid.push(idx);
      }
    } else if (nextProg <= maxGoalProgress) {
      if (!me.horses.includes(nextProg)) {
        valid.push(idx);
      }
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
      const canBonusReroll = dice === 6 && state.consecutiveBonuses < 2;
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
  const allHome = updatedMe.horses.every((h) => h >= HOME_START_PROGRESS);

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
        lastEventText: 'Tất cả ngựa đã về Chuồng Đích — Chiến thắng tuyệt đối!',
      },
    };
  }

  const earnedBonusTurn = (dice === 6 || kickedEnemy) && state.consecutiveBonuses < 2;
  const nextSide = earnedBonusTurn ? sideNo : (sideNo % state.playerCount) + 1;

  let eventMsg =
    currentProg === -1
      ? 'Xuất chuồng ngựa mới thành công!'
      : nextProg >= HOME_START_PROGRESS
        ? 'Một chú ngựa đã tiến thẳng vào Chuồng Đích an toàn!'
        : `Ngựa tiến thêm ${dice} bước.`;

  if (kickedEnemy) {
    eventMsg = 'Đá văng ngựa đối phương về chuồng! Được thưởng thêm lượt tung!';
  } else if (earnedBonusTurn) {
    eventMsg += ' Tung được 6 điểm nên được thưởng thêm lượt!';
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
