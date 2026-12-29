import { z } from 'zod';
import { createMulberry32 } from './prng.js';

export const SlidingPuzzleConfigSchema = z.object({
  gridSize: z.number().int().min(3).max(4).default(3),
  shuffleMoves: z.number().int().min(15).max(120).default(36),
});
export type SlidingPuzzleConfig = z.infer<typeof SlidingPuzzleConfigSchema>;

export const SLIDING_PUZZLE_MAX_MOVES = 5_000;

export const SlidingPuzzleSubmissionSchema = z.object({
  moves: z.array(z.number().int().min(1).max(15)).min(1).max(SLIDING_PUZZLE_MAX_MOVES),
});
export type SlidingPuzzleSubmission = z.infer<typeof SlidingPuzzleSubmissionSchema>;

export function isSlidingPuzzleSolved(tiles: readonly number[]): boolean {
  for (let i = 0; i < tiles.length - 1; i += 1) {
    if (tiles[i] !== i + 1) {
      return false;
    }
  }
  return tiles[tiles.length - 1] === 0;
}

function getAdjacentIndices(zeroIdx: number, gridSize: number): number[] {
  const row = Math.floor(zeroIdx / gridSize);
  const col = zeroIdx % gridSize;
  const neighbors: number[] = [];
  if (row > 0) neighbors.push((row - 1) * gridSize + col);
  if (row < gridSize - 1) neighbors.push((row + 1) * gridSize + col);
  if (col > 0) neighbors.push(row * gridSize + (col - 1));
  if (col < gridSize - 1) neighbors.push(row * gridSize + (col + 1));
  return neighbors;
}

export function createSlidingPuzzleBoard(
  seed: string,
  rawConfig?: unknown,
): {
  readonly gridSize: number;
  readonly tiles: number[];
} {
  const cfg = SlidingPuzzleConfigSchema.parse(rawConfig ?? {});
  const total = cfg.gridSize * cfg.gridSize;
  const tiles = Array.from({ length: total }, (_, idx) => (idx === total - 1 ? 0 : idx + 1));
  const rand = createMulberry32(seed);

  let zeroIdx = total - 1;
  let prevZeroIdx = -1;

  for (let step = 0; step < cfg.shuffleMoves; step += 1) {
    const candidates = getAdjacentIndices(zeroIdx, cfg.gridSize).filter(
      (idx) => idx !== prevZeroIdx,
    );
    const chosen = candidates[Math.floor(rand() * candidates.length)] ?? candidates[0]!;
    tiles[zeroIdx] = tiles[chosen]!;
    tiles[chosen] = 0;
    prevZeroIdx = zeroIdx;
    zeroIdx = chosen;
  }

  // Guarantee puzzle is not accidentally already in solved state
  if (isSlidingPuzzleSolved(tiles)) {
    const fallbackNeighbors = getAdjacentIndices(zeroIdx, cfg.gridSize);
    const swapIdx = fallbackNeighbors[0]!;
    tiles[zeroIdx] = tiles[swapIdx]!;
    tiles[swapIdx] = 0;
  }

  return { gridSize: cfg.gridSize, tiles };
}

export function slideTileIfValid(
  tiles: readonly number[],
  gridSize: number,
  tileValue: number,
): number[] | null {
  const tileIdx = tiles.indexOf(tileValue);
  const zeroIdx = tiles.indexOf(0);
  if (tileIdx < 0 || zeroIdx < 0 || tileValue <= 0) {
    return null;
  }

  const r1 = Math.floor(tileIdx / gridSize);
  const c1 = tileIdx % gridSize;
  const r2 = Math.floor(zeroIdx / gridSize);
  const c2 = zeroIdx % gridSize;
  if (Math.abs(r1 - r2) + Math.abs(c1 - c2) !== 1) {
    return null;
  }

  const next = [...tiles];
  next[zeroIdx] = tileValue;
  next[tileIdx] = 0;
  return next;
}

export function verifySlidingPuzzleReplay(
  seed: string,
  rawConfig: unknown,
  rawSubmission: unknown,
):
  | { readonly valid: true; readonly movesCount: number }
  | { readonly valid: false; readonly reason: string } {
  const parsedSub = SlidingPuzzleSubmissionSchema.safeParse(rawSubmission);
  if (!parsedSub.success) {
    return { valid: false, reason: 'Dữ liệu các bước trượt không hợp lệ.' };
  }

  const initial = createSlidingPuzzleBoard(seed, rawConfig);
  let current: number[] = initial.tiles;

  for (const tileValue of parsedSub.data.moves) {
    const stepped = slideTileIfValid(current, initial.gridSize, tileValue);
    if (!stepped) {
      return { valid: false, reason: 'Phát hiện bước di chuyển ô không hợp lệ.' };
    }
    current = stepped;
  }

  if (!isSlidingPuzzleSolved(current)) {
    return { valid: false, reason: 'Bảng số chưa được xếp hoàn chỉnh.' };
  }

  return { valid: true, movesCount: parsedSub.data.moves.length };
}
