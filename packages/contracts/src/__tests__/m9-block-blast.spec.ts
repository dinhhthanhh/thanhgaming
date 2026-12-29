import { describe, expect, it } from 'vitest';
import {
  BLOCK_BLAST_GRID_SIZE,
  applyBlockBlastPlacement,
  canPlaceBlockBlastPiece,
  createEmptyBlockBlastBoard,
  getBlockBlastTray,
  hasAnyValidBlockBlastMove,
  previewBlockBlastClear,
  verifyBlockBlastSubmission,
  type BlockBlastPiece,
} from '../games/block-blast.game.js';

describe('M9 Block Blast 8x8 — Deterministic Trays, Clears & Replay Verification', () => {
  it('generates deterministic 3-piece trays per seed and trayIndex', () => {
    const t0a = getBlockBlastTray('seed-bb-1', 0);
    const t0b = getBlockBlastTray('seed-bb-1', 0);
    const t1 = getBlockBlastTray('seed-bb-1', 1);
    const other = getBlockBlastTray('seed-bb-2', 0);

    expect(t0a).toHaveLength(3);
    expect(t0a.map((p) => p.id)).toEqual(t0b.map((p) => p.id));
    expect(t1).toHaveLength(3);
    expect(
      t0a.map((p) => p.id).join(',') !== other.map((p) => p.id).join(',') ||
        t0a.map((p) => p.colorIndex).join(',') !== other.map((p) => p.colorIndex).join(','),
    ).toBe(true);
  });

  it('validates bounds/overlap, clears simultaneous row + column, and computes combo score', () => {
    const board = createEmptyBlockBlastBoard();
    expect(board).toHaveLength(BLOCK_BLAST_GRID_SIZE * BLOCK_BLAST_GRID_SIZE);

    // Fill row 2 except col 3, and col 3 except row 2
    for (let i = 0; i < BLOCK_BLAST_GRID_SIZE; i += 1) {
      if (i !== 3) board[2 * BLOCK_BLAST_GRID_SIZE + i] = 1;
      if (i !== 2) board[i * BLOCK_BLAST_GRID_SIZE + 3] = 2;
    }

    const singleDot: BlockBlastPiece = {
      id: 'dot-1x1',
      name: '1x1',
      colorIndex: 3,
      width: 1,
      height: 1,
      cells: [[0, 0]],
    };

    expect(canPlaceBlockBlastPiece(board, singleDot, 2, 3)).toBe(true);
    expect(canPlaceBlockBlastPiece(board, singleDot, 2, 0)).toBe(false);
    expect(canPlaceBlockBlastPiece(board, singleDot, 8, 0)).toBe(false);

    const preview = previewBlockBlastClear(board, singleDot, 2, 3);
    expect(preview.clearedRows).toEqual([2]);
    expect(preview.clearedCols).toEqual([3]);

    const res = applyBlockBlastPlacement(board, singleDot, 2, 3, 1);
    expect(res.linesCleared).toBe(2);
    expect(res.nextCombo).toBe(2);
    // base=1 + lineBonus=(2*2*10 + 2*15)=70 + allClearBonus=100 => 171
    expect(res.gainedScore).toBe(171);
    expect(res.nextBoard.every((v) => v === 0)).toBe(true);
    expect(hasAnyValidBlockBlastMove(res.nextBoard, [singleDot])).toBe(true);
  });

  it('replays valid submissions and rejects overlap, duplicate slot, skipped tray, or impossible speed', () => {
    const seed = 'bb-verify-seed';
    const tray0 = getBlockBlastTray(seed, 0);
    let board = createEmptyBlockBlastBoard();
    const placements: { trayIndex: number; slotIndex: number; row: number; col: number }[] = [];

    for (let slotIndex = 0; slotIndex < tray0.length; slotIndex += 1) {
      const piece = tray0[slotIndex]!;
      let placed = false;
      for (let r = 0; r < BLOCK_BLAST_GRID_SIZE && !placed; r += 1) {
        for (let c = 0; c < BLOCK_BLAST_GRID_SIZE && !placed; c += 1) {
          if (canPlaceBlockBlastPiece(board, piece, r, c)) {
            board = applyBlockBlastPlacement(board, piece, r, c, 0).nextBoard;
            placements.push({ trayIndex: 0, slotIndex, row: r, col: c });
            placed = true;
          }
        }
      }
      expect(placed).toBe(true);
    }

    const ok = verifyBlockBlastSubmission({
      seed,
      gameConfig: { gridSize: 8 },
      rawSubmission: { placements, clientDurationMs: 1 },
      serverElapsedMs: 10_000,
    });
    expect(ok.valid).toBe(true);
    if (ok.valid) {
      expect(ok.verifiedScore).toBeGreaterThan(0);
      expect(ok.movesCount).toBe(3);
      // Authoritative serverElapsedMs must override forged clientDurationMs=1
      expect(ok.durationMs).toBe(10_000);
    }

    // Duplicate slotIndex rejected
    const dupSlot = verifyBlockBlastSubmission({
      seed,
      gameConfig: { gridSize: 8 },
      rawSubmission: {
        placements: [placements[0]!, placements[0]!],
      },
      serverElapsedMs: 10_000,
    });
    expect(dupSlot.valid).toBe(false);

    // Skipping straight to trayIndex 1 without finishing tray 0 rejected
    const skipTray = verifyBlockBlastSubmission({
      seed,
      gameConfig: { gridSize: 8 },
      rawSubmission: {
        placements: [{ trayIndex: 1, slotIndex: 0, row: 0, col: 0 }],
      },
      serverElapsedMs: 10_000,
    });
    expect(skipTray.valid).toBe(false);

    // Overlapping piece rejected (place slot 1 at same coordinate as slot 0)
    const overlap = verifyBlockBlastSubmission({
      seed,
      gameConfig: { gridSize: 8 },
      rawSubmission: {
        placements: [
          { trayIndex: 0, slotIndex: 0, row: 0, col: 0 },
          { trayIndex: 0, slotIndex: 1, row: 0, col: 0 },
        ],
      },
      serverElapsedMs: 10_000,
    });
    expect(overlap.valid).toBe(false);

    // Impossible speed rejected (> max 25 placements in 100ms)
    const manyPlacements = Array.from({ length: 30 }, (_, i) => ({
      trayIndex: Math.floor(i / 3),
      slotIndex: i % 3,
      row: 0,
      col: 0,
    }));
    const tooFast = verifyBlockBlastSubmission({
      seed,
      gameConfig: { gridSize: 8 },
      rawSubmission: { placements: manyPlacements },
      serverElapsedMs: 100,
    });
    expect(tooFast.valid).toBe(false);
  });
});
