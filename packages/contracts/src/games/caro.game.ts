import { z } from 'zod';

export const CaroConfigSchema = z.object({
  boardSize: z.number().int().min(9).max(19).default(15),
  winLength: z.number().int().min(4).max(5).default(5),
});
export type CaroConfig = z.infer<typeof CaroConfigSchema>;

export const CaroCoordSchema = z.object({
  row: z.number().int().min(0).max(18),
  col: z.number().int().min(0).max(18),
});
export type CaroCoord = z.infer<typeof CaroCoordSchema>;

export const CaroMoveActionSchema = z.object({
  type: z.literal('place_mark'),
  row: z.number().int().min(0).max(18),
  col: z.number().int().min(0).max(18),
});
export type CaroMoveAction = z.infer<typeof CaroMoveActionSchema>;

export interface CaroPublicState {
  readonly boardSize: number;
  readonly winLength: number;
  readonly cells: readonly (0 | 1 | 2)[];
  readonly activeSide: 1 | 2;
  readonly moveCount: number;
  readonly lastMove: { readonly row: number; readonly col: number; readonly side: 1 | 2 } | null;
  readonly winningLine: readonly CaroCoord[] | null;
}

export type CaroTransitionResult =
  | {
      readonly ok: true;
      readonly nextState: CaroPublicState;
      readonly finished: boolean;
      readonly outcome: 'side_win' | 'draw' | null;
      readonly winnerSideNo: 1 | 2 | null;
    }
  | {
      readonly ok: false;
      readonly reason: string;
    };

const DIRECTIONS: readonly (readonly [number, number])[] = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1],
];

export function createInitialCaroState(rawConfig?: unknown): CaroPublicState {
  const cfg = CaroConfigSchema.parse(rawConfig ?? {});
  return {
    boardSize: cfg.boardSize,
    winLength: cfg.winLength,
    cells: new Array<0 | 1 | 2>(cfg.boardSize * cfg.boardSize).fill(0),
    activeSide: 1,
    moveCount: 0,
    lastMove: null,
    winningLine: null,
  };
}

function findWinningLine(
  cells: readonly (0 | 1 | 2)[],
  boardSize: number,
  winLength: number,
  row: number,
  col: number,
  side: 1 | 2,
): CaroCoord[] | null {
  for (const [dr, dc] of DIRECTIONS) {
    const line: CaroCoord[] = [{ row, col }];

    for (let step = 1; step < boardSize; step += 1) {
      const r = row + dr * step;
      const c = col + dc * step;
      if (r < 0 || r >= boardSize || c < 0 || c >= boardSize) break;
      if (cells[r * boardSize + c] !== side) break;
      line.push({ row: r, col: c });
    }

    for (let step = 1; step < boardSize; step += 1) {
      const r = row - dr * step;
      const c = col - dc * step;
      if (r < 0 || r >= boardSize || c < 0 || c >= boardSize) break;
      if (cells[r * boardSize + c] !== side) break;
      line.unshift({ row: r, col: c });
    }

    if (line.length >= winLength) {
      return line;
    }
  }
  return null;
}

export function applyCaroMove(
  state: CaroPublicState,
  sideNo: 1 | 2,
  rawAction: unknown,
): CaroTransitionResult {
  if (state.winningLine !== null || state.moveCount >= state.boardSize * state.boardSize) {
    return { ok: false, reason: 'Ván đấu đã kết thúc.' };
  }
  if (sideNo !== state.activeSide) {
    return { ok: false, reason: 'Chưa tới lượt đánh của bạn.' };
  }

  const parsed = CaroMoveActionSchema.safeParse(rawAction);
  if (!parsed.success) {
    return { ok: false, reason: 'Nước đi không hợp lệ.' };
  }

  const { row, col } = parsed.data;
  if (row < 0 || row >= state.boardSize || col < 0 || col >= state.boardSize) {
    return { ok: false, reason: 'Tọa độ nằm ngoài bàn cờ.' };
  }

  const idx = row * state.boardSize + col;
  if (state.cells[idx] !== 0) {
    return { ok: false, reason: 'Ô này đã có quân cờ.' };
  }

  const nextCells = [...state.cells];
  nextCells[idx] = sideNo;
  const nextMoveCount = state.moveCount + 1;
  const winningLine = findWinningLine(
    nextCells,
    state.boardSize,
    state.winLength,
    row,
    col,
    sideNo,
  );

  if (winningLine) {
    return {
      ok: true,
      finished: true,
      outcome: 'side_win',
      winnerSideNo: sideNo,
      nextState: {
        ...state,
        cells: nextCells,
        moveCount: nextMoveCount,
        lastMove: { row, col, side: sideNo },
        winningLine,
      },
    };
  }

  if (nextMoveCount >= state.boardSize * state.boardSize) {
    return {
      ok: true,
      finished: true,
      outcome: 'draw',
      winnerSideNo: null,
      nextState: {
        ...state,
        cells: nextCells,
        moveCount: nextMoveCount,
        lastMove: { row, col, side: sideNo },
        winningLine: null,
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
      cells: nextCells,
      activeSide: sideNo === 1 ? 2 : 1,
      moveCount: nextMoveCount,
      lastMove: { row, col, side: sideNo },
      winningLine: null,
    },
  };
}
