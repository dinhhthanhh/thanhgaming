import { z } from 'zod';
import { createMulberry32 } from './prng.js';

export const BLOCK_BLAST_GRID_SIZE = 8;
export const BLOCK_BLAST_TRAY_SIZE = 3;
export const BLOCK_BLAST_MAX_PLACEMENTS = 2_400;

export const BlockBlastConfigSchema = z.object({
  gridSize: z.literal(8).default(8),
});
export type BlockBlastConfig = z.infer<typeof BlockBlastConfigSchema>;

export const BlockBlastPlacementSchema = z.object({
  trayIndex: z.number().int().min(0).max(800),
  slotIndex: z.number().int().min(0).max(2),
  row: z
    .number()
    .int()
    .min(0)
    .max(BLOCK_BLAST_GRID_SIZE - 1),
  col: z
    .number()
    .int()
    .min(0)
    .max(BLOCK_BLAST_GRID_SIZE - 1),
});
export type BlockBlastPlacement = z.infer<typeof BlockBlastPlacementSchema>;

export const BlockBlastSubmissionSchema = z.object({
  placements: z.array(BlockBlastPlacementSchema).max(BLOCK_BLAST_MAX_PLACEMENTS),
  clientDurationMs: z.number().int().min(0).max(3_600_000).optional(),
});
export type BlockBlastSubmission = z.infer<typeof BlockBlastSubmissionSchema>;

export interface BlockBlastPiece {
  readonly id: string;
  readonly name: string;
  readonly colorIndex: number;
  readonly width: number;
  readonly height: number;
  readonly cells: readonly (readonly [number, number])[];
}

function makePiece(
  id: string,
  name: string,
  colorIndex: number,
  cells: readonly (readonly [number, number])[],
): BlockBlastPiece {
  let maxR = 0;
  let maxC = 0;
  for (const [r, c] of cells) {
    if (r > maxR) maxR = r;
    if (c > maxC) maxC = c;
  }
  return {
    id,
    name,
    colorIndex,
    width: maxC + 1,
    height: maxR + 1,
    cells,
  };
}

export const BLOCK_BLAST_PIECE_CATALOG: readonly BlockBlastPiece[] = [
  makePiece('dot-1x1', '1×1', 1, [[0, 0]]),
  makePiece('line-1x2', '1×2', 2, [
    [0, 0],
    [0, 1],
  ]),
  makePiece('line-2x1', '2×1', 2, [
    [0, 0],
    [1, 0],
  ]),
  makePiece('line-1x3', '1×3', 3, [
    [0, 0],
    [0, 1],
    [0, 2],
  ]),
  makePiece('line-3x1', '3×1', 3, [
    [0, 0],
    [1, 0],
    [2, 0],
  ]),
  makePiece('line-1x4', '1×4', 4, [
    [0, 0],
    [0, 1],
    [0, 2],
    [0, 3],
  ]),
  makePiece('line-4x1', '4×1', 4, [
    [0, 0],
    [1, 0],
    [2, 0],
    [3, 0],
  ]),
  makePiece('line-1x5', '1×5', 5, [
    [0, 0],
    [0, 1],
    [0, 2],
    [0, 3],
    [0, 4],
  ]),
  makePiece('line-5x1', '5×1', 5, [
    [0, 0],
    [1, 0],
    [2, 0],
    [3, 0],
    [4, 0],
  ]),
  makePiece('sq-2x2', '2×2', 6, [
    [0, 0],
    [0, 1],
    [1, 0],
    [1, 1],
  ]),
  makePiece('sq-3x3', '3×3', 7, [
    [0, 0],
    [0, 1],
    [0, 2],
    [1, 0],
    [1, 1],
    [1, 2],
    [2, 0],
    [2, 1],
    [2, 2],
  ]),
  makePiece('l-small-a', 'L-3', 1, [
    [0, 0],
    [1, 0],
    [1, 1],
  ]),
  makePiece('l-small-b', 'J-3', 2, [
    [0, 1],
    [1, 0],
    [1, 1],
  ]),
  makePiece('l-big', 'L-5', 3, [
    [0, 0],
    [1, 0],
    [2, 0],
    [2, 1],
    [2, 2],
  ]),
  makePiece('t-4', 'T-4', 4, [
    [0, 0],
    [0, 1],
    [0, 2],
    [1, 1],
  ]),
  makePiece('s-4', 'S-4', 5, [
    [0, 1],
    [0, 2],
    [1, 0],
    [1, 1],
  ]),
  makePiece('z-4', 'Z-4', 6, [
    [0, 0],
    [0, 1],
    [1, 1],
    [1, 2],
  ]),
  makePiece('rect-2x3', '2×3', 7, [
    [0, 0],
    [0, 1],
    [0, 2],
    [1, 0],
    [1, 1],
    [1, 2],
  ]),
  makePiece('rect-3x2', '3×2', 7, [
    [0, 0],
    [0, 1],
    [1, 0],
    [1, 1],
    [2, 0],
    [2, 1],
  ]),
] as const;

export function createEmptyBlockBlastBoard(): number[] {
  return Array.from({ length: BLOCK_BLAST_GRID_SIZE * BLOCK_BLAST_GRID_SIZE }, () => 0);
}

export function getBlockBlastTray(seed: string, trayIndex: number): readonly BlockBlastPiece[] {
  const rand = createMulberry32(`${seed}:bb:tray:${trayIndex}`);
  const tray: BlockBlastPiece[] = [];
  for (let i = 0; i < BLOCK_BLAST_TRAY_SIZE; i += 1) {
    const idx = Math.floor(rand() * BLOCK_BLAST_PIECE_CATALOG.length);
    const piece = BLOCK_BLAST_PIECE_CATALOG[idx] ?? BLOCK_BLAST_PIECE_CATALOG[0]!;
    tray.push(piece);
  }
  return tray;
}

export function canPlaceBlockBlastPiece(
  board: readonly number[],
  piece: BlockBlastPiece,
  row: number,
  col: number,
): boolean {
  if (row < 0 || col < 0) return false;
  for (const [dr, dc] of piece.cells) {
    const r = row + dr;
    const c = col + dc;
    if (r < 0 || r >= BLOCK_BLAST_GRID_SIZE || c < 0 || c >= BLOCK_BLAST_GRID_SIZE) {
      return false;
    }
    if ((board[r * BLOCK_BLAST_GRID_SIZE + c] ?? 1) !== 0) {
      return false;
    }
  }
  return true;
}

function findFullLines(board: readonly number[]): {
  readonly clearedRows: number[];
  readonly clearedCols: number[];
} {
  const clearedRows: number[] = [];
  const clearedCols: number[] = [];

  for (let r = 0; r < BLOCK_BLAST_GRID_SIZE; r += 1) {
    let full = true;
    for (let c = 0; c < BLOCK_BLAST_GRID_SIZE; c += 1) {
      if ((board[r * BLOCK_BLAST_GRID_SIZE + c] ?? 0) === 0) {
        full = false;
        break;
      }
    }
    if (full) clearedRows.push(r);
  }

  for (let c = 0; c < BLOCK_BLAST_GRID_SIZE; c += 1) {
    let full = true;
    for (let r = 0; r < BLOCK_BLAST_GRID_SIZE; r += 1) {
      if ((board[r * BLOCK_BLAST_GRID_SIZE + c] ?? 0) === 0) {
        full = false;
        break;
      }
    }
    if (full) clearedCols.push(c);
  }

  return { clearedRows, clearedCols };
}

export function previewBlockBlastClear(
  board: readonly number[],
  piece: BlockBlastPiece,
  row: number,
  col: number,
): { readonly clearedRows: number[]; readonly clearedCols: number[] } {
  if (!canPlaceBlockBlastPiece(board, piece, row, col)) {
    return { clearedRows: [], clearedCols: [] };
  }
  const copy = [...board];
  for (const [dr, dc] of piece.cells) {
    copy[(row + dr) * BLOCK_BLAST_GRID_SIZE + (col + dc)] = piece.colorIndex;
  }
  return findFullLines(copy);
}

export function applyBlockBlastPlacement(
  board: readonly number[],
  piece: BlockBlastPiece,
  row: number,
  col: number,
  comboStreak: number,
): {
  readonly nextBoard: number[];
  readonly linesCleared: number;
  readonly nextCombo: number;
  readonly gainedScore: number;
  readonly clearedRows: readonly number[];
  readonly clearedCols: readonly number[];
} {
  const nextBoard = [...board];
  for (const [dr, dc] of piece.cells) {
    nextBoard[(row + dr) * BLOCK_BLAST_GRID_SIZE + (col + dc)] = piece.colorIndex;
  }

  const { clearedRows, clearedCols } = findFullLines(nextBoard);
  const linesCleared = clearedRows.length + clearedCols.length;

  for (const r of clearedRows) {
    for (let c = 0; c < BLOCK_BLAST_GRID_SIZE; c += 1) {
      nextBoard[r * BLOCK_BLAST_GRID_SIZE + c] = 0;
    }
  }
  for (const c of clearedCols) {
    for (let r = 0; r < BLOCK_BLAST_GRID_SIZE; r += 1) {
      nextBoard[r * BLOCK_BLAST_GRID_SIZE + c] = 0;
    }
  }

  const base = piece.cells.length;
  let nextCombo = 0;
  let gainedScore = base;

  if (linesCleared > 0) {
    nextCombo = comboStreak + 1;
    const lineBonus = linesCleared * linesCleared * 10 + (nextCombo > 1 ? nextCombo * 15 : 0);
    const allClearBonus = nextBoard.every((v) => v === 0) ? 100 : 0;
    gainedScore = base + lineBonus + allClearBonus;
  }

  return {
    nextBoard,
    linesCleared,
    nextCombo,
    gainedScore,
    clearedRows,
    clearedCols,
  };
}

export function hasAnyValidBlockBlastMove(
  board: readonly number[],
  pieces: readonly BlockBlastPiece[],
): boolean {
  for (const piece of pieces) {
    for (let r = 0; r < BLOCK_BLAST_GRID_SIZE; r += 1) {
      for (let c = 0; c < BLOCK_BLAST_GRID_SIZE; c += 1) {
        if (canPlaceBlockBlastPiece(board, piece, r, c)) {
          return true;
        }
      }
    }
  }
  return false;
}

export type BlockBlastVerificationResult =
  | {
      readonly valid: true;
      readonly verifiedScore: number;
      readonly movesCount: number;
      readonly maxCombo: number;
      readonly linesClearedTotal: number;
      readonly durationMs: number;
    }
  | {
      readonly valid: false;
      readonly reason: string;
    };

export function verifyBlockBlastSubmission(params: {
  readonly seed: string;
  readonly gameConfig?: unknown;
  readonly rawSubmission: unknown;
  readonly serverElapsedMs: number;
}): BlockBlastVerificationResult {
  const cfgParsed = BlockBlastConfigSchema.safeParse(params.gameConfig ?? {});
  if (!cfgParsed.success) {
    return { valid: false, reason: 'Cấu hình bàn Block Blast không hợp lệ.' };
  }

  const parsed = BlockBlastSubmissionSchema.safeParse(params.rawSubmission);
  if (!parsed.success) {
    return { valid: false, reason: 'Dữ liệu nước đặt gạch Block Blast không hợp lệ.' };
  }

  const { placements } = parsed.data;
  const maxAllowedMoves = Math.max(25, Math.ceil((params.serverElapsedMs / 1000) * 6));
  if (placements.length > maxAllowedMoves) {
    return { valid: false, reason: 'Tốc độ đặt gạch vượt quá ngưỡng vật lý cho phép.' };
  }

  let board = createEmptyBlockBlastBoard();
  let expectedTrayIndex = 0;
  let usedSlots = new Set<number>();
  let currentTray = getBlockBlastTray(params.seed, 0);
  let verifiedScore = 0;
  let comboStreak = 0;
  let maxCombo = 0;
  let linesClearedTotal = 0;

  for (const move of placements) {
    if (move.trayIndex !== expectedTrayIndex) {
      return {
        valid: false,
        reason: `Sai thứ tự khay gạch (đang ở khay ${expectedTrayIndex}, nhận ${move.trayIndex}).`,
      };
    }
    if (usedSlots.has(move.slotIndex)) {
      return {
        valid: false,
        reason: `Khối ở vị trí #${move.slotIndex + 1} của khay ${move.trayIndex} đã được đặt rồi.`,
      };
    }
    const piece = currentTray[move.slotIndex];
    if (!piece) {
      return { valid: false, reason: 'Không tìm thấy khối gạch tương ứng trong khay.' };
    }
    if (!canPlaceBlockBlastPiece(board, piece, move.row, move.col)) {
      return {
        valid: false,
        reason: `Nước đặt gạch tại (${move.row + 1}, ${move.col + 1}) bị đè ô hoặc tràn biên.`,
      };
    }

    const step = applyBlockBlastPlacement(board, piece, move.row, move.col, comboStreak);
    board = step.nextBoard;
    verifiedScore += step.gainedScore;
    comboStreak = step.nextCombo;
    if (comboStreak > maxCombo) maxCombo = comboStreak;
    linesClearedTotal += step.linesCleared;

    usedSlots.add(move.slotIndex);
    if (usedSlots.size === BLOCK_BLAST_TRAY_SIZE) {
      expectedTrayIndex += 1;
      usedSlots = new Set<number>();
      currentTray = getBlockBlastTray(params.seed, expectedTrayIndex);
    }
  }

  // Always rank tie-breaks using authoritative serverElapsedMs so clients cannot spoof 1ms runs
  const durationMs = Math.max(100, Math.round(params.serverElapsedMs));

  return {
    valid: true,
    verifiedScore,
    movesCount: placements.length,
    maxCombo,
    linesClearedTotal,
    durationMs,
  };
}
