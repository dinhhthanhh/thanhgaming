'use client';

import {
  type PikachuPoint,
  type PikachuStep,
  createPikachuBoard,
  findPikachuPath,
  hasAnyValidPikachuPair,
  reshufflePikachuRemaining,
} from '@thanhgaming/contracts';
import { CheckCircle2, Loader2, Shuffle } from 'lucide-react';
import { memo, useMemo, useState } from 'react';

const PIKACHU_ICONS = [
  '',
  '⚡',
  '🔥',
  '💎',
  '⭐',
  '🍀',
  '🍎',
  '🎵',
  '🚀',
  '👑',
  '🦊',
  '🐳',
  '🌈',
] as const;

interface PikachuGameProps {
  readonly seed: string;
  readonly config: Record<string, unknown>;
  readonly isSubmitting: boolean;
  readonly onComplete: (submission: { steps: PikachuStep[] }) => void;
}

export const PikachuGame = memo(function PikachuGame({
  seed,
  config,
  isSubmitting,
  onComplete,
}: PikachuGameProps) {
  const initialBoard = useMemo(() => createPikachuBoard(seed, config), [seed, config]);

  const [cells, setCells] = useState<number[]>(initialBoard.cells);
  const [selected, setSelected] = useState<PikachuPoint | null>(null);
  const [steps, setSteps] = useState<PikachuStep[]>([]);
  const [shuffleCount, setShuffleCount] = useState(0);
  const [cleared, setCleared] = useState(false);
  const [hintMsg, setHintMsg] = useState<string | null>(null);

  const remainingTiles = useMemo(() => cells.filter((v) => v !== 0).length, [cells]);

  const handleShuffle = () => {
    if (cleared || isSubmitting || shuffleCount >= 20) return;
    const nextIdx = shuffleCount + 1;
    const nextCells = reshufflePikachuRemaining(cells, seed, nextIdx);
    setCells(nextCells);
    setShuffleCount(nextIdx);
    setSteps((prev) => [...prev, { type: 'shuffle' }]);
    setSelected(null);
    setHintMsg('Đã đảo vị trí các hình còn lại!');
  };

  const handleCellClick = (r: number, c: number) => {
    if (cleared || isSubmitting) return;
    const val = cells[r * initialBoard.cols + c] ?? 0;
    if (val === 0) return;

    setHintMsg(null);
    if (!selected) {
      setSelected({ r, c });
      return;
    }

    if (selected.r === r && selected.c === c) {
      setSelected(null);
      return;
    }

    const path = findPikachuPath(cells, initialBoard.rows, initialBoard.cols, selected, { r, c });
    if (!path) {
      setSelected({ r, c });
      return;
    }

    const nextCells = [...cells];
    nextCells[selected.r * initialBoard.cols + selected.c] = 0;
    nextCells[r * initialBoard.cols + c] = 0;
    const nextSteps: PikachuStep[] = [
      ...steps,
      { type: 'pair', r1: selected.r, c1: selected.c, r2: r, c2: c },
    ];

    setCells(nextCells);
    setSteps(nextSteps);
    setSelected(null);

    if (nextCells.every((v) => v === 0)) {
      setCleared(true);
      onComplete({ steps: nextSteps });
      return;
    }

    if (!hasAnyValidPikachuPair(nextCells, initialBoard.rows, initialBoard.cols)) {
      setHintMsg('Hết cặp nối trực tiếp — hãy bấm "Đảo hình" để tiếp tục nhé!');
    }
  };

  return (
    <div className="mx-auto max-w-lg space-y-4 rounded-2xl border border-slate-800 bg-slate-950/80 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-slate-300">
          Còn lại: <strong className="text-emerald-300">{remainingTiles / 2} cặp hình</strong>
        </span>

        {!cleared && (
          <button
            type="button"
            onClick={handleShuffle}
            disabled={shuffleCount >= 20 || isSubmitting}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 font-semibold text-indigo-200 transition hover:bg-indigo-500/25 disabled:opacity-50"
          >
            <Shuffle className="h-3.5 w-3.5" />
            Đảo hình ({20 - shuffleCount})
          </button>
        )}
      </div>

      <p className="text-xs text-slate-400">
        Chọn 2 hình giống nhau có thể nối với nhau bằng tối đa 2 góc rẽ (được đi vòng ra sát mép
        ngoài bàn chơi).
      </p>

      {hintMsg && (
        <p className="rounded-lg bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200">
          {hintMsg}
        </p>
      )}

      <div
        className="grid gap-1.5 rounded-2xl bg-slate-900 p-3"
        style={{
          gridTemplateColumns: `repeat(${initialBoard.cols}, minmax(0, 1fr))`,
        }}
      >
        {cells.map((val, idx) => {
          const r = Math.floor(idx / initialBoard.cols);
          const c = idx % initialBoard.cols;
          const isSelected = selected?.r === r && selected?.c === c;

          if (val === 0) {
            return <div key={idx} className="aspect-square rounded-lg bg-slate-950/40" />;
          }

          return (
            <button
              key={idx}
              type="button"
              onClick={() => handleCellClick(r, c)}
              className={`flex aspect-square items-center justify-center rounded-xl text-xl transition sm:text-2xl ${
                isSelected
                  ? 'scale-105 border-2 border-amber-400 bg-amber-500/25 shadow-lg'
                  : 'border border-slate-700/80 bg-slate-800/90 hover:border-indigo-400/60 hover:bg-slate-800'
              }`}
            >
              {PIKACHU_ICONS[val] ?? '⭐'}
            </button>
          );
        })}
      </div>

      {cleared && (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 p-3 text-sm font-bold text-emerald-200">
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Đang lưu thời gian hoàn thành...
            </>
          ) : (
            <>
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              Xuất sắc! Bạn đã dọn sạch bàn Pikachu!
            </>
          )}
        </div>
      )}
    </div>
  );
});
