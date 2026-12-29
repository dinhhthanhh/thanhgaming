'use client';

import {
  SLIDING_PUZZLE_MAX_MOVES,
  createSlidingPuzzleBoard,
  isSlidingPuzzleSolved,
  slideTileIfValid,
} from '@thanhgaming/contracts';
import { AlertCircle, CheckCircle2, Loader2, RotateCcw } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { playComboSound, playMoveSound } from '@/lib/sound-effects';

interface SlidingPuzzleGameProps {
  readonly seed: string;
  readonly config: Record<string, unknown>;
  readonly isSubmitting: boolean;
  readonly submitError?: string | null;
  readonly onRetrySubmit?: () => void;
  readonly onComplete: (submission: { moves: number[] }) => void;
}

export const SlidingPuzzleGame = memo(function SlidingPuzzleGame({
  seed,
  config,
  isSubmitting,
  submitError,
  onRetrySubmit,
  onComplete,
}: SlidingPuzzleGameProps) {
  const initialBoard = useMemo(() => createSlidingPuzzleBoard(seed, config), [seed, config]);

  const [tiles, setTiles] = useState<number[]>(initialBoard.tiles);
  const [moves, setMoves] = useState<number[]>([]);
  const [solved, setSolved] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const handleTilePress = useCallback(
    (tileValue: number) => {
      if (solved || isSubmitting || tileValue === 0 || moves.length >= SLIDING_PUZZLE_MAX_MOVES) {
        return;
      }
      const stepped = slideTileIfValid(tiles, initialBoard.gridSize, tileValue);
      if (!stepped) {
        return;
      }
      const nextMoves = [...moves, tileValue];
      setTiles(stepped);
      setMoves(nextMoves);

      if (isSlidingPuzzleSolved(stepped)) {
        playComboSound(3);
        setSolved(true);
        onComplete({ moves: nextMoves });
      } else {
        playMoveSound();
      }
    },
    [initialBoard.gridSize, isSubmitting, moves, onComplete, solved, tiles],
  );

  // Move the tile neighboring the empty slot in the direction of input (Arrow/WASD or swipe)
  const slideByDirection = useCallback(
    (dir: 'up' | 'down' | 'left' | 'right') => {
      if (solved || isSubmitting) return;
      const size = initialBoard.gridSize;
      const emptyIdx = tiles.indexOf(0);
      if (emptyIdx < 0) return;
      const er = Math.floor(emptyIdx / size);
      const ec = emptyIdx % size;
      // If user presses Up, the tile BELOW the empty slot slides UP into it.
      const tr = dir === 'up' ? er + 1 : dir === 'down' ? er - 1 : er;
      const tc = dir === 'left' ? ec + 1 : dir === 'right' ? ec - 1 : ec;
      if (tr < 0 || tr >= size || tc < 0 || tc >= size) return;
      const tileVal = tiles[tr * size + tc] ?? 0;
      if (tileVal > 0) {
        handleTilePress(tileVal);
      }
    },
    [handleTilePress, initialBoard.gridSize, isSubmitting, solved, tiles],
  );

  const slideByDirectionRef = useRef(slideByDirection);
  useEffect(() => {
    slideByDirectionRef.current = slideByDirection;
  }, [slideByDirection]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        slideByDirectionRef.current('up');
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        e.preventDefault();
        slideByDirectionRef.current('down');
      } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        e.preventDefault();
        slideByDirectionRef.current('left');
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        e.preventDefault();
        slideByDirectionRef.current('right');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleReset = () => {
    if (solved || isSubmitting) return;
    setTiles(initialBoard.tiles);
    setMoves([]);
  };

  return (
    <div className="mx-auto max-w-sm space-y-4 rounded-2xl border border-slate-800 bg-slate-950/80 p-5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-slate-300">
          Số bước trượt: <strong className="text-indigo-300">{moves.length}</strong>
        </span>
        {!solved && (
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-slate-300 hover:bg-slate-800"
          >
            <RotateCcw className="h-3 w-3" />
            Xếp lại từ đầu
          </button>
        )}
      </div>

      <p className="text-xs text-slate-400">
        Chạm ô số, <strong>vuốt màn hình</strong> hoặc nhấn <strong>phím Mũi tên / WASD</strong> để
        trượt về thứ tự 1 → {initialBoard.gridSize * initialBoard.gridSize - 1}.
      </p>

      {!solved && moves.length >= SLIDING_PUZZLE_MAX_MOVES - 200 && (
        <p className="flex items-center gap-1.5 rounded-lg bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200">
          <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          Bạn sắp chạm giới hạn {SLIDING_PUZZLE_MAX_MOVES} bước — hãy bấm &ldquo;Xếp lại từ
          đầu&rdquo; nếu cần!
        </p>
      )}

      <div
        onTouchStart={(e) => {
          const t = e.touches[0];
          if (t) touchStartRef.current = { x: t.clientX, y: t.clientY };
        }}
        onTouchEnd={(e) => {
          const start = touchStartRef.current;
          touchStartRef.current = null;
          const t = e.changedTouches[0];
          if (!start || !t) return;
          const dx = t.clientX - start.x;
          const dy = t.clientY - start.y;
          if (Math.max(Math.abs(dx), Math.abs(dy)) < 28) return;
          if (Math.abs(dx) > Math.abs(dy)) {
            slideByDirection(dx > 0 ? 'right' : 'left');
          } else {
            slideByDirection(dy > 0 ? 'down' : 'up');
          }
        }}
        className="grid touch-none select-none gap-2.5 rounded-2xl bg-slate-900 p-3"
        style={{
          gridTemplateColumns: `repeat(${initialBoard.gridSize}, minmax(0, 1fr))`,
        }}
      >
        {tiles.map((val, idx) =>
          val === 0 ? (
            <div
              key={`empty-${idx}`}
              className="aspect-square rounded-xl border border-dashed border-slate-800 bg-slate-950/60"
            />
          ) : (
            <button
              key={`tile-${val}`}
              type="button"
              disabled={solved || isSubmitting}
              onClick={() => handleTilePress(val)}
              className={`flex aspect-square items-center justify-center rounded-xl text-xl font-extrabold shadow-md transition active:scale-95 ${
                val === idx + 1
                  ? 'border border-emerald-500/40 bg-emerald-500/20 text-emerald-200'
                  : 'border border-indigo-400/30 bg-indigo-500/20 text-white hover:bg-indigo-500/30'
              }`}
            >
              {val}
            </button>
          ),
        )}
      </div>

      {solved &&
        (isSubmitting ? (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-indigo-500/40 bg-indigo-500/15 p-3 text-sm font-bold text-indigo-100">
            <Loader2 className="h-4 w-4 animate-spin" />
            Đang gửi kết quả hoàn thành...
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
          <div className="flex items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 p-3 text-sm font-bold text-emerald-200">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            Tuyệt vời! Bạn đã xếp xong trong {moves.length} bước!
          </div>
        ))}
    </div>
  );
});
