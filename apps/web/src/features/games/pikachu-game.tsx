'use client';

import {
  type PikachuPoint,
  type PikachuStep,
  createPikachuBoard,
  findFirstValidPikachuPair,
  findPikachuPath,
  hasAnyValidPikachuPair,
  reshufflePikachuRemaining,
} from '@thanhgaming/contracts';
import { AlertCircle, CheckCircle2, Lightbulb, Loader2, RotateCcw, Shuffle } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { playComboSound, playMoveSound } from '@/lib/sound-effects';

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
  readonly submitError?: string | null;
  readonly onRetrySubmit?: () => void;
  readonly onComplete: (submission: { steps: PikachuStep[] }) => void;
}

export const PikachuGame = memo(function PikachuGame({
  seed,
  config,
  isSubmitting,
  submitError,
  onRetrySubmit,
  onComplete,
}: PikachuGameProps) {
  const initialBoard = useMemo(() => createPikachuBoard(seed, config), [seed, config]);

  const [cells, setCells] = useState<number[]>(initialBoard.cells);
  const [selected, setSelected] = useState<PikachuPoint | null>(null);
  const [steps, setSteps] = useState<PikachuStep[]>([]);
  const [shuffleCount, setShuffleCount] = useState(0);
  const [isAutoShuffling, setIsAutoShuffling] = useState(false);
  const [cleared, setCleared] = useState(false);
  const [hintMsg, setHintMsg] = useState<string | null>(null);
  const [hintPair, setHintPair] = useState<readonly [PikachuPoint, PikachuPoint] | null>(null);
  const [activePath, setActivePath] = useState<readonly PikachuPoint[] | null>(null);
  const pathTimerRef = useRef<number | null>(null);
  const hintTimerRef = useRef<number | null>(null);
  const autoShuffleTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pathTimerRef.current !== null) window.clearTimeout(pathTimerRef.current);
      if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current);
      if (autoShuffleTimerRef.current !== null) window.clearTimeout(autoShuffleTimerRef.current);
    };
  }, []);

  const remainingTiles = useMemo(() => cells.filter((v) => v !== 0).length, [cells]);

  const handleShuffle = () => {
    if (cleared || isSubmitting || isAutoShuffling || shuffleCount >= 20) return;
    if (autoShuffleTimerRef.current !== null) {
      window.clearTimeout(autoShuffleTimerRef.current);
      autoShuffleTimerRef.current = null;
    }
    const nextIdx = shuffleCount + 1;
    const nextCells = reshufflePikachuRemaining(cells, seed, nextIdx);
    setCells(nextCells);
    setShuffleCount(nextIdx);
    setSteps((prev) => [...prev, { type: 'shuffle' }]);
    setSelected(null);
    setHintPair(null);
    setHintMsg('Đã đảo vị trí các hình còn lại!');
    playMoveSound();
  };

  const handleFindHint = () => {
    if (cleared || isSubmitting || isAutoShuffling) return;
    const pair = findFirstValidPikachuPair(cells, initialBoard.rows, initialBoard.cols);
    if (pair) {
      setHintPair(pair);
      setHintMsg('Gợi ý: thử nối 2 ô đang phát sáng xanh ngọc nhé!');
      if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current);
      hintTimerRef.current = window.setTimeout(() => setHintPair(null), 1_800);
      return;
    }
    setHintMsg('Không còn cặp nối trực tiếp — bấm "Đảo hình" nhé!');
  };

  const handleCellClick = (r: number, c: number) => {
    if (cleared || isSubmitting || isAutoShuffling) return;
    const val = cells[r * initialBoard.cols + c] ?? 0;
    if (val === 0) return;

    setHintMsg(null);
    const isClickingFirstHinted =
      hintPair !== null &&
      !selected &&
      ((hintPair[0].r === r && hintPair[0].c === c) ||
        (hintPair[1].r === r && hintPair[1].c === c));
    if (!isClickingFirstHinted) {
      setHintPair(null);
    }
    if (!selected) {
      setSelected({ r, c });
      playMoveSound();
      return;
    }

    if (selected.r === r && selected.c === c) {
      setSelected(null);
      return;
    }

    const path = findPikachuPath(cells, initialBoard.rows, initialBoard.cols, selected, { r, c });
    if (!path) {
      setSelected({ r, c });
      playMoveSound();
      return;
    }

    playComboSound(1);
    setActivePath(path);
    if (pathTimerRef.current !== null) window.clearTimeout(pathTimerRef.current);
    pathTimerRef.current = window.setTimeout(() => setActivePath(null), 240);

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
      playComboSound(4);
      setCleared(true);
      onComplete({ steps: nextSteps });
      return;
    }

    if (!hasAnyValidPikachuPair(nextCells, initialBoard.rows, initialBoard.cols)) {
      if (shuffleCount < 20) {
        setIsAutoShuffling(true);
        setHintMsg('Hết cặp nối — đang tự động đảo hình mượt mà!');
        if (autoShuffleTimerRef.current !== null) window.clearTimeout(autoShuffleTimerRef.current);
        const startShuffleCount = shuffleCount;
        const rows = initialBoard.rows;
        const cols = initialBoard.cols;
        autoShuffleTimerRef.current = window.setTimeout(() => {
          autoShuffleTimerRef.current = null;
          let cur = nextCells;
          let idx = startShuffleCount;
          const extraSteps: PikachuStep[] = [];
          while (idx < 20 && !hasAnyValidPikachuPair(cur, rows, cols)) {
            idx += 1;
            cur = reshufflePikachuRemaining(cur, seed, idx);
            extraSteps.push({ type: 'shuffle' });
          }
          setCells(cur);
          setShuffleCount(idx);
          setSteps((prev) => [...prev, ...extraSteps]);
          setSelected(null);
          setIsAutoShuffling(false);
          setHintMsg(
            hasAnyValidPikachuPair(cur, rows, cols)
              ? null
              : 'Hết cặp nối trực tiếp — đã dùng hết lượt đảo hình.',
          );
        }, 300);
      } else {
        setHintMsg('Hết cặp nối trực tiếp — đã dùng hết lượt đảo hình.');
      }
    }
  };

  // Convert padded path coordinates (-1..rows, -1..cols) into square SVG coordinates inside p-3 gutter
  const svgPoints = useMemo(() => {
    if (!activePath || activePath.length < 2) return null;
    const cols = initialBoard.cols;
    const rows = initialBoard.rows;
    return activePath
      .map((pt) => {
        const x = pt.c < 0 ? -16 : pt.c >= cols ? cols * 100 + 16 : (pt.c + 0.5) * 100;
        const y = pt.r < 0 ? -16 : pt.r >= rows ? rows * 100 + 16 : (pt.r + 0.5) * 100;
        return `${x},${y}`;
      })
      .join(' ');
  }, [activePath, initialBoard.cols, initialBoard.rows]);

  return (
    <div className="mx-auto max-w-lg space-y-4 rounded-2xl border border-slate-800 bg-slate-950/80 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-slate-300">
          Còn lại: <strong className="text-emerald-300">{remainingTiles / 2} cặp hình</strong>
        </span>

        {!cleared && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleFindHint}
              disabled={isSubmitting || isAutoShuffling}
              className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 font-semibold text-cyan-200 transition hover:bg-cyan-500/25 disabled:opacity-50"
            >
              <Lightbulb className="h-3.5 w-3.5" />
              Gợi ý
            </button>
            <button
              type="button"
              onClick={handleShuffle}
              disabled={shuffleCount >= 20 || isSubmitting || isAutoShuffling}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 font-semibold text-indigo-200 transition hover:bg-indigo-500/25 disabled:opacity-50"
            >
              <Shuffle className="h-3.5 w-3.5" />
              Đảo hình ({20 - shuffleCount})
            </button>
          </div>
        )}
      </div>

      <p className="text-xs text-slate-400">
        Chọn 2 hình giống nhau có thể nối với nhau bằng tối đa 2 góc rẽ (được đi vòng ra sát mép
        ngoài bàn chơi).
      </p>

      {hintMsg && (
        <p
          className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
            hintPair
              ? 'border border-cyan-500/30 bg-cyan-500/15 text-cyan-200'
              : 'bg-amber-500/15 text-amber-200'
          }`}
        >
          {hintMsg}
        </p>
      )}

      <div className="relative rounded-2xl bg-slate-900 p-3">
        <div
          className="grid gap-1.5"
          style={{
            gridTemplateColumns: `repeat(${initialBoard.cols}, minmax(0, 1fr))`,
          }}
        >
          {cells.map((val, idx) => {
            const r = Math.floor(idx / initialBoard.cols);
            const c = idx % initialBoard.cols;
            const isSelected = selected?.r === r && selected?.c === c;
            const isHinted =
              hintPair !== null &&
              ((hintPair[0].r === r && hintPair[0].c === c) ||
                (hintPair[1].r === r && hintPair[1].c === c));

            if (val === 0) {
              return <div key={idx} className="aspect-square rounded-lg bg-slate-950/40" />;
            }

            return (
              <button
                key={idx}
                type="button"
                aria-label={`Ô hàng ${r + 1} cột ${c + 1}: ${PIKACHU_ICONS[val] ?? 'Hình'}`}
                onClick={() => handleCellClick(r, c)}
                className={`flex aspect-square items-center justify-center rounded-xl text-xl transition sm:text-2xl ${
                  isSelected
                    ? 'scale-105 border-2 border-amber-400 bg-amber-500/25 shadow-lg'
                    : isHinted
                      ? 'animate-pulse border-2 border-cyan-300 bg-cyan-500/25 ring-2 ring-cyan-400/70'
                      : 'border border-slate-700/80 bg-slate-800/90 hover:border-indigo-400/60 hover:bg-slate-800'
                }`}
              >
                {PIKACHU_ICONS[val] ?? '⭐'}
              </button>
            );
          })}
        </div>

        {svgPoints && (
          <svg
            viewBox={`0 0 ${initialBoard.cols * 100} ${initialBoard.rows * 100}`}
            className="pointer-events-none absolute inset-3 overflow-visible"
          >
            <polyline
              points={svgPoints}
              fill="none"
              stroke="#22d3ee"
              strokeWidth="10"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity="0.95"
            />
            <polyline
              points={svgPoints}
              fill="none"
              stroke="#fef08a"
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </div>

      {cleared &&
        (isSubmitting ? (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-indigo-500/40 bg-indigo-500/15 p-3 text-sm font-bold text-indigo-100">
            <Loader2 className="h-4 w-4 animate-spin" />
            Đang lưu thời gian hoàn thành...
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
            Xuất sắc! Bạn đã dọn sạch bàn Pikachu!
          </div>
        ))}
    </div>
  );
});
