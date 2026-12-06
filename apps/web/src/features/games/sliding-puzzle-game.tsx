'use client';

import {
  createSlidingPuzzleBoard,
  isSlidingPuzzleSolved,
  slideTileIfValid,
} from '@thanhgaming/contracts';
import { CheckCircle2, Loader2, RotateCcw } from 'lucide-react';
import { memo, useMemo, useState } from 'react';

interface SlidingPuzzleGameProps {
  readonly seed: string;
  readonly config: Record<string, unknown>;
  readonly isSubmitting: boolean;
  readonly onComplete: (submission: { moves: number[] }) => void;
}

export const SlidingPuzzleGame = memo(function SlidingPuzzleGame({
  seed,
  config,
  isSubmitting,
  onComplete,
}: SlidingPuzzleGameProps) {
  const initialBoard = useMemo(() => createSlidingPuzzleBoard(seed, config), [seed, config]);

  const [tiles, setTiles] = useState<number[]>(initialBoard.tiles);
  const [moves, setMoves] = useState<number[]>([]);
  const [solved, setSolved] = useState(false);

  const handleTilePress = (tileValue: number) => {
    if (solved || isSubmitting || tileValue === 0) {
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
      setSolved(true);
      onComplete({ moves: nextMoves });
    }
  };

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
        Chạm vào ô số nằm sát ô trống để trượt các số theo đúng thứ tự 1 →{' '}
        {initialBoard.gridSize * initialBoard.gridSize - 1}.
      </p>

      <div
        className="grid gap-2.5 rounded-2xl bg-slate-900 p-3"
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

      {solved && (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 p-3 text-sm font-bold text-emerald-200">
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Đang gửi kết quả hoàn thành...
            </>
          ) : (
            <>
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              Tuyệt vời! Bạn đã xếp xong trong {moves.length} bước!
            </>
          )}
        </div>
      )}
    </div>
  );
});
