import { z } from 'zod';
import { createMulberry32 } from './prng.js';

export const PikachuConfigSchema = z.object({
  rows: z.number().int().min(4).max(8).default(6),
  cols: z.number().int().min(4).max(8).default(6),
  iconTypes: z.number().int().min(6).max(12).default(9),
});
export type PikachuConfig = z.infer<typeof PikachuConfigSchema>;

export interface PikachuPoint {
  readonly r: number;
  readonly c: number;
}

export const PikachuStepSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('pair'),
    r1: z.number().int().min(0).max(7),
    c1: z.number().int().min(0).max(7),
    r2: z.number().int().min(0).max(7),
    c2: z.number().int().min(0).max(7),
  }),
  z.object({
    type: z.literal('shuffle'),
  }),
]);
export type PikachuStep = z.infer<typeof PikachuStepSchema>;

export const PikachuSubmissionSchema = z.object({
  steps: z.array(PikachuStepSchema).min(1).max(500),
});
export type PikachuSubmission = z.infer<typeof PikachuSubmissionSchema>;

function isEmptyCell(
  cells: readonly number[],
  rows: number,
  cols: number,
  r: number,
  c: number,
): boolean {
  if (r < 0 || r >= rows || c < 0 || c >= cols) {
    return true;
  }
  return cells[r * cols + c] === 0;
}

function isStraightLineClear(
  cells: readonly number[],
  rows: number,
  cols: number,
  p1: PikachuPoint,
  p2: PikachuPoint,
): boolean {
  if (p1.r === p2.r) {
    const minC = Math.min(p1.c, p2.c);
    const maxC = Math.max(p1.c, p2.c);
    for (let c = minC + 1; c < maxC; c += 1) {
      if (!isEmptyCell(cells, rows, cols, p1.r, c)) return false;
    }
    return true;
  }
  if (p1.c === p2.c) {
    const minR = Math.min(p1.r, p2.r);
    const maxR = Math.max(p1.r, p2.r);
    for (let r = minR + 1; r < maxR; r += 1) {
      if (!isEmptyCell(cells, rows, cols, r, p1.c)) return false;
    }
    return true;
  }
  return false;
}

function checkOneTurnPath(
  cells: readonly number[],
  rows: number,
  cols: number,
  p1: PikachuPoint,
  p2: PikachuPoint,
): PikachuPoint[] | null {
  const cornerA: PikachuPoint = { r: p1.r, c: p2.c };
  if (
    isEmptyCell(cells, rows, cols, cornerA.r, cornerA.c) &&
    isStraightLineClear(cells, rows, cols, p1, cornerA) &&
    isStraightLineClear(cells, rows, cols, cornerA, p2)
  ) {
    return [p1, cornerA, p2];
  }

  const cornerB: PikachuPoint = { r: p2.r, c: p1.c };
  if (
    isEmptyCell(cells, rows, cols, cornerB.r, cornerB.c) &&
    isStraightLineClear(cells, rows, cols, p1, cornerB) &&
    isStraightLineClear(cells, rows, cols, cornerB, p2)
  ) {
    return [p1, cornerB, p2];
  }

  return null;
}

/**
 * Classic Onet / Lianliankan <= 2 turns (<= 3 segments) pathfinder,
 * allowing outer border lanes (-1 and rows/cols).
 */
export function findPikachuPath(
  cells: readonly number[],
  rows: number,
  cols: number,
  p1: PikachuPoint,
  p2: PikachuPoint,
): PikachuPoint[] | null {
  if (p1.r === p2.r && p1.c === p2.c) {
    return null;
  }
  if (
    p1.r < 0 ||
    p1.r >= rows ||
    p1.c < 0 ||
    p1.c >= cols ||
    p2.r < 0 ||
    p2.r >= rows ||
    p2.c < 0 ||
    p2.c >= cols
  ) {
    return null;
  }

  const v1 = cells[p1.r * cols + p1.c] ?? 0;
  const v2 = cells[p2.r * cols + p2.c] ?? 0;
  if (v1 === 0 || v1 !== v2) {
    return null;
  }

  if (isStraightLineClear(cells, rows, cols, p1, p2)) {
    return [p1, p2];
  }

  const oneTurn = checkOneTurnPath(cells, rows, cols, p1, p2);
  if (oneTurn) {
    return oneTurn;
  }

  for (let c = -1; c <= cols; c += 1) {
    if (c === p1.c) continue;
    const mid: PikachuPoint = { r: p1.r, c };
    if (!isEmptyCell(cells, rows, cols, mid.r, mid.c)) continue;
    if (isStraightLineClear(cells, rows, cols, p1, mid)) {
      const sub = checkOneTurnPath(cells, rows, cols, mid, p2);
      if (sub) {
        return [p1, ...sub];
      }
    }
  }

  for (let r = -1; r <= rows; r += 1) {
    if (r === p1.r) continue;
    const mid: PikachuPoint = { r, c: p1.c };
    if (!isEmptyCell(cells, rows, cols, mid.r, mid.c)) continue;
    if (isStraightLineClear(cells, rows, cols, p1, mid)) {
      const sub = checkOneTurnPath(cells, rows, cols, mid, p2);
      if (sub) {
        return [p1, ...sub];
      }
    }
  }

  return null;
}

export function hasAnyValidPikachuPair(
  cells: readonly number[],
  rows: number,
  cols: number,
): boolean {
  const total = rows * cols;
  for (let i = 0; i < total; i += 1) {
    const v1 = cells[i] ?? 0;
    if (v1 === 0) continue;
    const p1 = { r: Math.floor(i / cols), c: i % cols };
    for (let j = i + 1; j < total; j += 1) {
      if (cells[j] !== v1) continue;
      const p2 = { r: Math.floor(j / cols), c: j % cols };
      if (findPikachuPath(cells, rows, cols, p1, p2) !== null) {
        return true;
      }
    }
  }
  return false;
}

export function reshufflePikachuRemaining(
  cells: readonly number[],
  seed: string,
  shuffleIndex: number,
): number[] {
  const rand = createMulberry32(`${seed}:shuffle:${shuffleIndex}`);
  const nonZeroIndices: number[] = [];
  const values: number[] = [];
  for (let i = 0; i < cells.length; i += 1) {
    const val = cells[i] ?? 0;
    if (val > 0) {
      nonZeroIndices.push(i);
      values.push(val);
    }
  }
  for (let i = values.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = values[i]!;
    values[i] = values[j]!;
    values[j] = tmp;
  }
  const next = [...cells];
  for (let k = 0; k < nonZeroIndices.length; k += 1) {
    next[nonZeroIndices[k]!] = values[k]!;
  }
  return next;
}

export function createPikachuBoard(
  seed: string,
  rawConfig?: unknown,
): {
  readonly rows: number;
  readonly cols: number;
  readonly cells: number[];
} {
  const parsed = PikachuConfigSchema.parse(rawConfig ?? {});
  const rows = parsed.rows;
  const cols = (rows * parsed.cols) % 2 === 0 ? parsed.cols : parsed.cols + 1;
  const totalPairs = (rows * cols) / 2;

  const pool: number[] = [];
  for (let p = 0; p < totalPairs; p += 1) {
    const icon = (p % parsed.iconTypes) + 1;
    pool.push(icon, icon);
  }

  const rand = createMulberry32(seed);
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = pool[i]!;
    pool[i] = pool[j]!;
    pool[j] = tmp;
  }

  let cells = pool;
  for (let attempt = 0; attempt < 5 && !hasAnyValidPikachuPair(cells, rows, cols); attempt += 1) {
    cells = reshufflePikachuRemaining(cells, `${seed}:init`, attempt);
  }

  return { rows, cols, cells };
}

export function verifyPikachuReplay(
  seed: string,
  rawConfig: unknown,
  rawSubmission: unknown,
):
  | { readonly valid: true; readonly movesCount: number }
  | { readonly valid: false; readonly reason: string } {
  const parsedSub = PikachuSubmissionSchema.safeParse(rawSubmission);
  if (!parsedSub.success) {
    return { valid: false, reason: 'Dữ liệu các bước nối hình không hợp lệ.' };
  }

  const initial = createPikachuBoard(seed, rawConfig);
  let cells = initial.cells;
  let shuffleCounter = 0;

  for (const step of parsedSub.data.steps) {
    if (step.type === 'shuffle') {
      shuffleCounter += 1;
      if (shuffleCounter > 25) {
        return { valid: false, reason: 'Số lần đảo bàn vượt giới hạn cho phép.' };
      }
      cells = reshufflePikachuRemaining(cells, seed, shuffleCounter);
    } else {
      const path = findPikachuPath(
        cells,
        initial.rows,
        initial.cols,
        { r: step.r1, c: step.c1 },
        { r: step.r2, c: step.c2 },
      );
      if (!path) {
        return { valid: false, reason: 'Cặp hình được nối bị cản hoặc quá 2 góc rẽ.' };
      }
      const next = [...cells];
      next[step.r1 * initial.cols + step.c1] = 0;
      next[step.r2 * initial.cols + step.c2] = 0;
      cells = next;
    }
  }

  if (cells.some((v) => v !== 0)) {
    return { valid: false, reason: 'Bàn chơi vẫn còn hình chưa nối hết.' };
  }

  return { valid: true, movesCount: parsedSub.data.steps.length };
}
