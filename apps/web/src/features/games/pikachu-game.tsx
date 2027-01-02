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
import {
  Lightbulb,
  Shuffle,
  Zap,
  Flame,
  Gem,
  Star,
  Clover,
  Apple,
  Music,
  Rocket,
  Crown,
  PawPrint,
  Fish,
  Rainbow,
} from 'lucide-react';
import { AttemptFeedback, type AttemptFeedbackProps } from './attempt-feedback';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { playComboSound, playMoveSound } from '@/lib/sound-effects';

const PIKACHU_ICONS = [
  [Zap, 'Tia chớp', 'text-yellow-300'],
  [Flame, 'Lửa', 'text-orange-400'],
  [Gem, 'Kim cương', 'text-sky-300'],
  [Star, 'Ngôi sao', 'text-amber-300'],
  [Clover, 'Cỏ bốn lá', 'text-green-400'],
  [Apple, 'Táo', 'text-rose-400'],
  [Music, 'Nốt nhạc', 'text-violet-300'],
  [Rocket, 'Tên lửa', 'text-cyan-300'],
  [Crown, 'Vương miện', 'text-pink-400'],
  [PawPrint, 'Dấu chân', 'text-orange-300'],
  [Fish, 'Cá', 'text-teal-300'],
  [Rainbow, 'Cầu vồng', 'text-fuchsia-300'],
] as const;

interface PikachuGameProps extends AttemptFeedbackProps {
  readonly seed: string;
  readonly config: Record<string, unknown>;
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
    if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current);
    const nextIdx = shuffleCount + 1;
    const nextCells = reshufflePikachuRemaining(cells, seed, nextIdx);
    setCells(nextCells);
    setActivePath(null);
    setShuffleCount(nextIdx);
    setSteps((prev) => [...prev, { type: 'shuffle' }]);
    setSelected(null);
    setHintPair(null);
    setHintMsg(
      hasAnyValidPikachuPair(nextCells, initialBoard.rows, initialBoard.cols)
        ? 'Đã đảo hình. Hãy tìm cặp mới!'
        : nextIdx >= 20
          ? 'Hết lượt đảo và không còn đường nối.'
          : 'Chưa có cặp nào. Hãy đảo lại.',
    );
    playMoveSound();
  };

  const handleFindHint = () => {
    if (cleared || isSubmitting || isAutoShuffling) return;
    const pair = findFirstValidPikachuPair(cells, initialBoard.rows, initialBoard.cols);
    if (pair) {
      setSelected(null);
      setHintPair(pair);
      setHintMsg('Nối hai ô viền xanh nhé!');
      if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current);
      hintTimerRef.current = window.setTimeout(() => {
        setHintPair(null);
        setHintMsg(null);
      }, 2500);
      return;
    }
    setHintMsg(
      shuffleCount >= 20 ? 'Hết lượt đảo và không còn đường nối.' : 'Không còn cặp. Hãy đảo hình.',
    );
  };

  const handleCellClick = (r: number, c: number) => {
    if (cleared || isSubmitting || isAutoShuffling) return;
    const val = cells[r * initialBoard.cols + c] ?? 0;
    if (val === 0) return;

    if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current);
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
      setHintMsg(
        val === cells[selected.r * initialBoard.cols + selected.c]
          ? 'Đường nối bị chặn. Thử một cặp khác nhé.'
          : 'Hai hình khác nhau. Hãy ghép với ô vừa chọn.',
      );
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
        setHintMsg('Hết đường nối, đang đảo hình…');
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
    <div className="mx-auto max-w-lg space-y-2 rounded-2xl bg-slate-950/80 p-1.5 sm:p-4">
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
              className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 font-semibold text-cyan-200 transition hover:bg-cyan-500/25 disabled:opacity-50"
            >
              <Lightbulb className="h-3.5 w-3.5" />
              Gợi ý
            </button>
            <button
              type="button"
              onClick={handleShuffle}
              disabled={shuffleCount >= 20 || isSubmitting || isAutoShuffling}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 font-semibold text-indigo-200 transition hover:bg-indigo-500/25 disabled:opacity-50"
            >
              <Shuffle className="h-3.5 w-3.5" />
              Đảo hình ({20 - shuffleCount})
            </button>
          </div>
        )}
      </div>

      <p
        role="status"
        className={`min-h-9 text-center text-sm ${hintPair ? 'text-cyan-200' : hintMsg ? 'text-amber-200' : 'text-slate-300'}`}
      >
        {hintMsg ?? 'Nối hai hình giống nhau, tối đa hai góc rẽ.'}
      </p>

      <div className="relative rounded-2xl bg-slate-900 p-3">
        <div
          className="grid"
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

            const [Icon, label, tint] = PIKACHU_ICONS[val - 1]!;
            return (
              <button
                key={idx}
                disabled={isSubmitting || isAutoShuffling}
                aria-pressed={isSelected}
                type="button"
                aria-label={`Ô hàng ${r + 1} cột ${c + 1}: ${label}`}
                onClick={() => handleCellClick(r, c)}
                className={`flex min-w-0 aspect-square items-center justify-center rounded-lg transition [box-shadow:inset_0_0_0_2px_#0f172a] sm:rounded-xl ${
                  isSelected
                    ? 'scale-105 border-2 border-amber-400 bg-amber-500/25 shadow-lg'
                    : isHinted
                      ? 'animate-pulse border-2 border-cyan-300 bg-cyan-500/25 ring-2 ring-cyan-400/70'
                      : 'border border-slate-700/80 bg-slate-800/90 hover:border-indigo-400/60 hover:bg-slate-800'
                }`}
              >
                <Icon className={`size-[62%] fill-current/20 ${tint}`} strokeWidth={2.3} />
              </button>
            );
          })}
        </div>

        {svgPoints && (
          <svg
            viewBox={`0 0 ${initialBoard.cols * 100} ${initialBoard.rows * 100}`}
            aria-hidden="true"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-3 h-[calc(100%-1.5rem)] w-[calc(100%-1.5rem)] overflow-visible"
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

      {cleared && (
        <AttemptFeedback
          isSubmitting={isSubmitting}
          submitError={submitError}
          onRetrySubmit={onRetrySubmit}
        />
      )}
    </div>
  );
});
