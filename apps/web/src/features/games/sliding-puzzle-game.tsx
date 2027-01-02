'use client';

import {
  SLIDING_PUZZLE_MAX_MOVES,
  createSlidingPuzzleBoard,
  isSlidingPuzzleSolved,
  slideTileIfValid,
} from '@thanhgaming/contracts';
import { AlertCircle, RotateCcw } from 'lucide-react';
import { AttemptFeedback, type AttemptFeedbackProps } from './attempt-feedback';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { playComboSound, playMoveSound } from '@/lib/sound-effects';

interface SlidingPuzzleGameProps extends AttemptFeedbackProps {
  readonly seed: string;
  readonly config: Record<string, unknown>;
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
      if (e.ctrlKey || e.altKey || e.metaKey || e.defaultPrevented || target?.isContentEditable)
        return;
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
    <div className="mx-auto max-w-sm space-y-4 rounded-2xl border border-slate-800 bg-slate-950/80 p-2.5 sm:p-4">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-slate-300">
          Số bước trượt: <strong className="text-indigo-300">{moves.length}</strong>
        </span>
        {!solved && (
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-slate-300 hover:bg-slate-800"
          >
            <RotateCcw className="h-3 w-3" />
            Xếp lại từ đầu
          </button>
        )}
      </div>

      <p className="text-xs text-slate-400">
        Xếp từ 1 đến {initialBoard.gridSize ** 2 - 1}. Chạm ô cạnh khoảng trống hoặc vuốt để trượt.{' '}
        <strong className="text-emerald-300">Ô xanh ngọc</strong> đã đúng vị trí.
      </p>

      {!solved && moves.length >= SLIDING_PUZZLE_MAX_MOVES - 200 && (
        <p className="flex items-center gap-1.5 rounded-lg bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200">
          <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          Bạn sắp chạm giới hạn {SLIDING_PUZZLE_MAX_MOVES} bước — hãy bấm &ldquo;Xếp lại từ
          đầu&rdquo; nếu cần!
        </p>
      )}

      <div
        onTouchCancel={() => {
          touchStartRef.current = null;
        }}
        onTouchStart={(e) => {
          if (e.touches.length !== 1) {
            touchStartRef.current = null;
            return;
          }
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
          if (e.cancelable) e.preventDefault();
          if (Math.abs(dx) > Math.abs(dy)) {
            slideByDirection(dx > 0 ? 'right' : 'left');
          } else {
            slideByDirection(dy > 0 ? 'down' : 'up');
          }
        }}
        className="grid touch-none select-none gap-1.5 rounded-2xl bg-slate-900 p-2 sm:gap-2.5"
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
              disabled={solved || isSubmitting || moves.length >= SLIDING_PUZZLE_MAX_MOVES}
              onClick={() => handleTilePress(val)}
              aria-label={`Ô số ${val}${val === idx + 1 ? ', đúng vị trí' : ''}`}
              className={`flex aspect-square items-center justify-center rounded-xl text-2xl font-extrabold tabular-nums shadow-sm transition active:scale-95 ${
                val === idx + 1
                  ? 'border-b-4 border-emerald-700 bg-emerald-300 text-emerald-950'
                  : 'border-b-4 border-indigo-800 bg-indigo-500 text-white hover:bg-indigo-400'
              }`}
            >
              {val}
            </button>
          ),
        )}
      </div>

      {solved && (
        <AttemptFeedback
          isSubmitting={isSubmitting}
          submitError={submitError}
          onRetrySubmit={onRetrySubmit}
        />
      )}
    </div>
  );
});
