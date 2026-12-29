'use client';

import {
  BLOCK_BLAST_GRID_SIZE,
  BLOCK_BLAST_MAX_PLACEMENTS,
  type BlockBlastPiece,
  type BlockBlastPlacement,
  applyBlockBlastPlacement,
  canPlaceBlockBlastPiece,
  createEmptyBlockBlastBoard,
  getBlockBlastTray,
  hasAnyValidBlockBlastMove,
  previewBlockBlastClear,
} from '@thanhgaming/contracts';
import { AlertCircle, Flame, Flag, Loader2, RotateCcw, Sparkles, Trophy } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { computeServerRemainingMs } from '@/lib/server-clock';
import { playComboSound, playMoveSound } from '@/lib/sound-effects';

interface BlockBlastGameProps {
  readonly publicSeed: string;
  readonly deadlineAt?: string | null;
  readonly isSubmitting: boolean;
  readonly submitError?: string | null;
  readonly onRetrySubmit?: () => void;
  readonly onFinishRun: (submission: {
    placements: BlockBlastPlacement[];
    clientDurationMs: number;
  }) => void;
}

const TILE_COLORS: Readonly<Record<number, string>> = {
  1: 'bg-cyan-400 border-cyan-200/70 shadow-cyan-500/30',
  2: 'bg-sky-500 border-sky-200/70 shadow-sky-500/30',
  3: 'bg-amber-400 border-amber-200/70 shadow-amber-500/30',
  4: 'bg-emerald-400 border-emerald-200/70 shadow-emerald-500/30',
  5: 'bg-violet-500 border-violet-200/70 shadow-violet-500/30',
  6: 'bg-rose-500 border-rose-200/70 shadow-rose-500/30',
  7: 'bg-orange-400 border-orange-200/70 shadow-orange-500/30',
};

const CELL_INDICES = Array.from(
  { length: BLOCK_BLAST_GRID_SIZE * BLOCK_BLAST_GRID_SIZE },
  (_, i) => i,
);

export const BlockBlastGame = memo(function BlockBlastGame({
  publicSeed,
  deadlineAt,
  isSubmitting,
  submitError,
  onRetrySubmit,
  onFinishRun,
}: BlockBlastGameProps) {
  const [board, setBoard] = useState<number[]>(() => createEmptyBlockBlastBoard());
  const [trayIndex, setTrayIndex] = useState(0);
  const [usedSlots, setUsedSlots] = useState<readonly number[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<number | null>(0);
  const [hoverCell, setHoverCell] = useState<{ readonly row: number; readonly col: number } | null>(
    null,
  );
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [placements, setPlacements] = useState<BlockBlastPlacement[]>([]);
  const [flashCells, setFlashCells] = useState<ReadonlySet<number>>(() => new Set());
  const [toast, setToast] = useState<string | null>(null);
  const [gameOver, setGameOver] = useState(false);

  const startedAtMsRef = useRef<number>(0);
  const submittedRef = useRef(false);
  const placementsRef = useRef<BlockBlastPlacement[]>([]);
  const onFinishRunRef = useRef(onFinishRun);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const dragRectRef = useRef<DOMRect | null>(null);
  const dragSlotRef = useRef<number | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const [draggingSlot, setDraggingSlot] = useState<number | null>(null);
  const [dragGhost, setDragGhost] = useState<{
    readonly x: number;
    readonly y: number;
    readonly piece: BlockBlastPiece;
  } | null>(null);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
        flashTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    onFinishRunRef.current = onFinishRun;
  }, [onFinishRun]);

  useEffect(() => {
    placementsRef.current = placements;
  }, [placements]);

  const currentTray = useMemo(
    () => getBlockBlastTray(publicSeed, trayIndex),
    [publicSeed, trayIndex],
  );

  const slotCanFit = useMemo(
    () =>
      currentTray.map(
        (piece, idx) => !usedSlots.includes(idx) && hasAnyValidBlockBlastMove(board, [piece]),
      ),
    [board, currentTray, usedSlots],
  );

  const remainingPieces = useMemo(
    () =>
      currentTray
        .map((piece, idx) => ({ piece, idx }))
        .filter((item) => !usedSlots.includes(item.idx)),
    [currentTray, usedSlots],
  );

  const activeSlot =
    draggingSlot !== null
      ? draggingSlot
      : selectedSlot !== null && !usedSlots.includes(selectedSlot)
        ? selectedSlot
        : (remainingPieces[0]?.idx ?? null);
  const activePiece: BlockBlastPiece | null =
    activeSlot !== null ? (currentTray[activeSlot] ?? null) : null;

  const submitFinal = useCallback((finalPlacements: BlockBlastPlacement[]) => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    setGameOver(true);
    const clientDurationMs =
      startedAtMsRef.current > 0
        ? Math.max(150, Math.round(performance.now() - startedAtMsRef.current))
        : 500;
    onFinishRunRef.current({
      placements: finalPlacements,
      clientDurationMs,
    });
  }, []);

  // Auto-submit just before stage deadline expires
  useEffect(() => {
    if (!deadlineAt || gameOver) return;
    const timer = window.setInterval(() => {
      if (submittedRef.current) {
        window.clearInterval(timer);
        return;
      }
      if (computeServerRemainingMs(deadlineAt) <= 400) {
        window.clearInterval(timer);
        submitFinal(placementsRef.current);
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [deadlineAt, gameOver, submitFinal]);

  const clampCellForPiece = useCallback(
    (piece: BlockBlastPiece | null, row: number, col: number) => {
      if (!piece) return { row, col };
      return {
        row: Math.max(0, Math.min(BLOCK_BLAST_GRID_SIZE - piece.height, row)),
        col: Math.max(0, Math.min(BLOCK_BLAST_GRID_SIZE - piece.width, col)),
      };
    },
    [],
  );

  const { previewSet, previewValid, clearRowSet, clearColSet } = useMemo(() => {
    const pSet = new Set<number>();
    const rSet = new Set<number>();
    const cSet = new Set<number>();
    if (!activePiece || !hoverCell || gameOver) {
      return { previewSet: pSet, previewValid: false, clearRowSet: rSet, clearColSet: cSet };
    }
    const anchor = clampCellForPiece(activePiece, hoverCell.row, hoverCell.col);
    const valid = canPlaceBlockBlastPiece(board, activePiece, anchor.row, anchor.col);
    for (const [dr, dc] of activePiece.cells) {
      const r = anchor.row + dr;
      const c = anchor.col + dc;
      if (r >= 0 && r < BLOCK_BLAST_GRID_SIZE && c >= 0 && c < BLOCK_BLAST_GRID_SIZE) {
        pSet.add(r * BLOCK_BLAST_GRID_SIZE + c);
      }
    }
    if (valid) {
      const clears = previewBlockBlastClear(board, activePiece, anchor.row, anchor.col);
      clears.clearedRows.forEach((r) => rSet.add(r));
      clears.clearedCols.forEach((c) => cSet.add(c));
    }
    return { previewSet: pSet, previewValid: valid, clearRowSet: rSet, clearColSet: cSet };
  }, [activePiece, board, clampCellForPiece, gameOver, hoverCell]);

  const attemptPlace = useCallback(
    (slotIndex: number, row: number, col: number) => {
      if (gameOver || isSubmitting || submittedRef.current) return;
      if (usedSlots.includes(slotIndex)) return;
      const piece = currentTray[slotIndex];
      if (!piece || !canPlaceBlockBlastPiece(board, piece, row, col)) {
        return;
      }

      if (startedAtMsRef.current === 0) {
        startedAtMsRef.current = performance.now();
      }

      const step = applyBlockBlastPlacement(board, piece, row, col, combo);
      const nextPlacements: BlockBlastPlacement[] = [
        ...placements,
        { trayIndex, slotIndex, row, col },
      ];
      const nextUsed = [...usedSlots, slotIndex];

      setBoard(step.nextBoard);
      setScore((prev) => prev + step.gainedScore);
      setCombo(step.nextCombo);
      setPlacements(nextPlacements);
      placementsRef.current = nextPlacements;
      setHoverCell(null);

      if (step.linesCleared > 0) {
        playComboSound(step.nextCombo);
        const fSet = new Set<number>();
        for (const r of step.clearedRows) {
          for (let c = 0; c < BLOCK_BLAST_GRID_SIZE; c += 1) {
            fSet.add(r * BLOCK_BLAST_GRID_SIZE + c);
          }
        }
        for (const c of step.clearedCols) {
          for (let r = 0; r < BLOCK_BLAST_GRID_SIZE; r += 1) {
            fSet.add(r * BLOCK_BLAST_GRID_SIZE + c);
          }
        }
        setFlashCells(fSet);
        if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
        flashTimerRef.current = window.setTimeout(() => {
          flashTimerRef.current = null;
          setFlashCells(new Set());
        }, 220);
        setToast(
          step.nextCombo > 1
            ? `Nổ ${step.linesCleared} hàng · Combo ×${step.nextCombo}! (+${step.gainedScore})`
            : `Nổ ${step.linesCleared} hàng! (+${step.gainedScore})`,
        );
      } else {
        playMoveSound();
        setToast(null);
      }

      if (nextPlacements.length >= BLOCK_BLAST_MAX_PLACEMENTS) {
        setToast('Đã đạt giới hạn nước đặt gạch — đang gửi điểm lượt này!');
        submitFinal(nextPlacements);
        return;
      }

      let nextTrayIdx = trayIndex;
      let nextPiecesToCheck: BlockBlastPiece[];

      if (nextUsed.length >= 3) {
        nextTrayIdx = trayIndex + 1;
        setTrayIndex(nextTrayIdx);
        setUsedSlots([]);
        const upcoming = getBlockBlastTray(publicSeed, nextTrayIdx);
        nextPiecesToCheck = [...upcoming];
        const firstPlaceableUpcoming =
          upcoming.findIndex((p) => hasAnyValidBlockBlastMove(step.nextBoard, [p])) ?? 0;
        setSelectedSlot(firstPlaceableUpcoming >= 0 ? firstPlaceableUpcoming : 0);
      } else {
        setUsedSlots(nextUsed);
        nextPiecesToCheck = currentTray.filter((_, i) => !nextUsed.includes(i));
        const firstLeft = [0, 1, 2].find((i) => !nextUsed.includes(i)) ?? null;
        const firstPlaceable =
          [0, 1, 2].find(
            (i) =>
              !nextUsed.includes(i) &&
              currentTray[i] !== undefined &&
              hasAnyValidBlockBlastMove(step.nextBoard, [currentTray[i]!]),
          ) ?? firstLeft;
        setSelectedSlot(firstPlaceable);
      }

      if (!hasAnyValidBlockBlastMove(step.nextBoard, nextPiecesToCheck)) {
        setToast('Hết nước đặt gạch — đang gửi điểm lượt này!');
        submitFinal(nextPlacements);
      }
    },
    [
      board,
      combo,
      currentTray,
      gameOver,
      isSubmitting,
      placements,
      publicSeed,
      submitFinal,
      trayIndex,
      usedSlots,
    ],
  );

  const clientPointToCell = useCallback(
    (clientX: number, clientY: number, piece: BlockBlastPiece | null, pointerType?: string) => {
      const rect = dragRectRef.current ?? gridRef.current?.getBoundingClientRect();
      if (!rect || !piece) return null;
      const pad = 8; // matches Tailwind p-2
      const innerLeft = rect.left + pad;
      const innerTop = rect.top + pad;
      const innerW = Math.max(1, rect.width - pad * 2);
      const innerH = Math.max(1, rect.height - pad * 2);
      const cellW = innerW / BLOCK_BLAST_GRID_SIZE;
      const cellH = innerH / BLOCK_BLAST_GRID_SIZE;
      const adjustedY = pointerType === 'touch' ? clientY - cellH * 1.4 : clientY;
      const rawCol = Math.floor((clientX - innerLeft) / cellW - (piece.width - 1) / 2);
      const rawRow = Math.floor((adjustedY - innerTop) / cellH - (piece.height - 1) / 2);
      if (
        clientX < innerLeft - cellW ||
        clientX > innerLeft + innerW + cellW ||
        adjustedY < innerTop - cellH ||
        adjustedY > innerTop + innerH + cellH
      ) {
        return null;
      }
      return {
        row: Math.max(0, Math.min(BLOCK_BLAST_GRID_SIZE - piece.height, rawRow)),
        col: Math.max(0, Math.min(BLOCK_BLAST_GRID_SIZE - piece.width, rawCol)),
      };
    },
    [],
  );

  const handlePiecePointerDown = (
    slotIdx: number,
    piece: BlockBlastPiece,
    initialX: number,
    initialY: number,
  ) => {
    if (gameOver || isSubmitting || usedSlots.includes(slotIdx)) return;
    dragCleanupRef.current?.();
    dragRectRef.current = gridRef.current?.getBoundingClientRect() ?? null;
    setSelectedSlot(slotIdx);
    dragSlotRef.current = slotIdx;
    setDraggingSlot(slotIdx);
    let moved = false;
    const startX = initialX;
    const startY = initialY;

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      dragRectRef.current = null;
      dragCleanupRef.current = null;
    };
    const onMove = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 6) {
        moved = true;
      }
      if (moved) {
        setDragGhost({ x: ev.clientX, y: ev.clientY, piece });
      }
      const cell = clientPointToCell(ev.clientX, ev.clientY, piece, ev.pointerType);
      setHoverCell((prev) => (prev?.row === cell?.row && prev?.col === cell?.col ? prev : cell));
    };
    const onUp = (ev: PointerEvent) => {
      const cell = clientPointToCell(ev.clientX, ev.clientY, piece, ev.pointerType);
      cleanup();
      const droppedSlot = dragSlotRef.current;
      dragSlotRef.current = null;
      setDraggingSlot(null);
      setDragGhost(null);
      if (moved && cell && droppedSlot !== null) {
        attemptPlace(droppedSlot, cell.row, cell.col);
      } else {
        setHoverCell(null);
      }
    };
    const onCancel = () => {
      cleanup();
      dragSlotRef.current = null;
      setDraggingSlot(null);
      setDragGhost(null);
      setHoverCell(null);
    };
    dragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };

  return (
    <div className="mx-auto max-w-md space-y-3 rounded-2xl border border-slate-800 bg-slate-950/85 p-3.5 sm:p-4">
      {/* Header điểm & combo */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/20 px-3 py-1 text-sm font-extrabold text-amber-300">
            <Trophy className="h-4 w-4" />
            {score}
          </span>
          {combo > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/20 px-2.5 py-1 text-xs font-extrabold text-rose-300">
              <Flame className="h-3.5 w-3.5" />
              Combo ×{combo}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold text-slate-400">
            Khay #{trayIndex + 1} · {placements.length} nước
          </span>
          {!gameOver && placements.length > 0 && (
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => submitFinal(placements)}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
            >
              <Flag className="h-3 w-3" />
              Chốt điểm
            </button>
          )}
        </div>
      </div>

      {toast && (
        <div className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-emerald-200">
          <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}

      {/* Bàn cờ 8x8 */}
      <div
        ref={gridRef}
        onMouseLeave={() => draggingSlot === null && setHoverCell(null)}
        className="mx-auto grid aspect-square w-full max-w-[336px] touch-none select-none grid-cols-8 gap-1 rounded-2xl border border-slate-700/80 bg-slate-900 p-2"
      >
        {CELL_INDICES.map((idx) => {
          const r = Math.floor(idx / BLOCK_BLAST_GRID_SIZE);
          const c = idx % BLOCK_BLAST_GRID_SIZE;
          const val = board[idx] ?? 0;
          const inPreview = previewSet.has(idx);
          const willClear = clearRowSet.has(r) || clearColSet.has(c);
          const isFlash = flashCells.has(idx);

          let cellClass = 'border-slate-800/80 bg-slate-950/75';
          if (isFlash) {
            cellClass = 'scale-105 border-amber-200 bg-amber-300 shadow-lg shadow-amber-400/60';
          } else if (val > 0) {
            cellClass = `${TILE_COLORS[val] ?? TILE_COLORS[1]!} border shadow-sm ${
              willClear ? 'ring-2 ring-amber-300 brightness-125' : ''
            }`;
          } else if (inPreview) {
            cellClass = previewValid
              ? 'border-emerald-300/80 bg-emerald-400/45'
              : 'border-rose-400/80 bg-rose-500/35';
          } else if (willClear && previewValid) {
            cellClass = 'border-amber-400/60 bg-amber-400/20';
          }

          return (
            <button
              key={idx}
              type="button"
              disabled={gameOver || isSubmitting}
              aria-label={`Ô ${r + 1}-${c + 1}`}
              onMouseEnter={() => {
                if (draggingSlot === null) {
                  setHoverCell(clampCellForPiece(activePiece, r, c));
                }
              }}
              onClick={() => {
                if (activeSlot !== null) {
                  const anchor = clampCellForPiece(activePiece, r, c);
                  attemptPlace(activeSlot, anchor.row, anchor.col);
                }
              }}
              className={`rounded-md border transition duration-100 ${cellClass}`}
            />
          );
        })}
      </div>

      {/* Khay 3 khối gạch */}
      <div className="space-y-2">
        <p className="text-center text-[11px] text-slate-400">
          Kéo thả khối lên bàn 8×8 hoặc chạm chọn khối rồi bấm vào ô muốn đặt.
        </p>
        <div className="grid grid-cols-3 gap-2.5">
          {currentTray.map((piece, slotIdx) => {
            const used = usedSlots.includes(slotIdx);
            const selected = activeSlot === slotIdx && !used;
            const canFit = Boolean(slotCanFit[slotIdx]);

            return (
              <button
                key={`${trayIndex}-${slotIdx}`}
                type="button"
                disabled={used || gameOver || isSubmitting}
                aria-label={`Khối ${slotIdx + 1} (${piece.width}×${piece.height})${used ? ' — đã đặt' : !canFit ? ' — chưa đủ chỗ' : ''}`}
                onPointerDown={(e) => {
                  e.preventDefault();
                  handlePiecePointerDown(slotIdx, piece, e.clientX, e.clientY);
                }}
                onClick={() => !used && setSelectedSlot(slotIdx)}
                className={`flex min-h-[78px] cursor-pointer touch-none select-none flex-col items-center justify-center rounded-xl border p-2 transition ${
                  used
                    ? 'border-slate-800/60 bg-slate-900/30 opacity-25'
                    : selected
                      ? 'border-emerald-400 bg-emerald-500/10 ring-1 ring-emerald-400/60'
                      : !canFit
                        ? 'border-rose-500/40 bg-rose-950/20 opacity-60'
                        : 'border-slate-700 bg-slate-900/70 hover:border-indigo-400/60'
                }`}
              >
                {!used && (
                  <div
                    className="grid gap-[3px]"
                    style={{
                      gridTemplateColumns: `repeat(${piece.width}, 12px)`,
                      gridTemplateRows: `repeat(${piece.height}, 12px)`,
                    }}
                  >
                    {Array.from({ length: piece.height * piece.width }, (_, cellIdx) => {
                      const pr = Math.floor(cellIdx / piece.width);
                      const pc = cellIdx % piece.width;
                      const filled = piece.cells.some(([cr, cc]) => cr === pr && cc === pc);
                      return (
                        <span
                          key={cellIdx}
                          className={`h-3 w-3 rounded-[3px] ${
                            filled ? (TILE_COLORS[piece.colorIndex] ?? TILE_COLORS[1]!) : ''
                          }`}
                        />
                      );
                    })}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {dragGhost && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-1/2 opacity-85 drop-shadow-2xl"
          style={{ left: dragGhost.x, top: dragGhost.y }}
        >
          <div
            className="grid gap-1"
            style={{
              gridTemplateColumns: `repeat(${dragGhost.piece.width}, 28px)`,
              gridTemplateRows: `repeat(${dragGhost.piece.height}, 28px)`,
            }}
          >
            {Array.from(
              { length: dragGhost.piece.height * dragGhost.piece.width },
              (_, cellIdx) => {
                const pr = Math.floor(cellIdx / dragGhost.piece.width);
                const pc = cellIdx % dragGhost.piece.width;
                const filled = dragGhost.piece.cells.some(([cr, cc]) => cr === pr && cc === pc);
                return (
                  <span
                    key={cellIdx}
                    className={`h-7 w-7 rounded-md border ${
                      filled
                        ? (TILE_COLORS[dragGhost.piece.colorIndex] ?? TILE_COLORS[1]!)
                        : 'border-transparent'
                    }`}
                  />
                );
              },
            )}
          </div>
        </div>
      )}

      {gameOver &&
        (isSubmitting ? (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-indigo-500/40 bg-indigo-500/15 p-3 text-xs font-bold text-indigo-100">
            <Loader2 className="h-4 w-4 animate-spin" />
            Đang xác minh chuỗi đặt gạch &amp; lưu {score} điểm...
          </div>
        ) : submitError ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 p-3 text-xs font-bold text-rose-200">
            <span className="inline-flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
              {submitError}
            </span>
            {onRetrySubmit && (
              <button
                type="button"
                onClick={onRetrySubmit}
                className="inline-flex items-center gap-1 rounded-lg bg-rose-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-400"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Thử gửi lại
              </button>
            )}
          </div>
        ) : (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 p-3 text-xs font-bold text-emerald-200">
            Đã ghi nhận {score} điểm cho lượt xếp gạch này!
          </div>
        ))}
    </div>
  );
});
