'use client';

import { FlappyBirdConfigSchema, getFlappyPipeCenterY } from '@thanhgaming/contracts';
import { Loader2, Trophy } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

interface FlappyBirdCanvasProps {
  readonly publicSeed: string;
  readonly config: Record<string, unknown>;
  readonly isSubmitting: boolean;
  readonly onFinishRun: (submission: {
    score: number;
    flaps: number;
    clientDurationMs: number;
  }) => void;
}

const CANVAS_W = 360;
const CANVAS_H = 420;
const BIRD_X = 76;
const BIRD_RADIUS = 13;
const PIPE_WIDTH = 52;
const PIPE_SPACING = 195;

function drawScene(
  ctx: CanvasRenderingContext2D,
  birdY: number,
  pipes: readonly { x: number; centerY: number }[],
  halfGap: number,
  showReadyOverlay: boolean,
): void {
  ctx.fillStyle = '#0c162d';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  ctx.fillStyle = '#10b981';
  for (const pipe of pipes) {
    const topH = Math.max(0, pipe.centerY - halfGap);
    const bottomY = pipe.centerY + halfGap;
    ctx.fillRect(pipe.x, 0, PIPE_WIDTH, topH);
    ctx.fillRect(pipe.x, bottomY, PIPE_WIDTH, CANVAS_H - 18 - bottomY);
  }

  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, CANVAS_H - 18, CANVAS_W, 18);

  ctx.beginPath();
  ctx.arc(BIRD_X, birdY, BIRD_RADIUS, 0, Math.PI * 2);
  ctx.fillStyle = '#fbbf24';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#fef3c7';
  ctx.stroke();

  if (showReadyOverlay) {
    ctx.fillStyle = 'rgba(9, 13, 22, 0.65)';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Chạm màn hình hoặc bấm Phím Cách', CANVAS_W / 2, CANVAS_H / 2 - 8);
    ctx.fillStyle = '#a5b4fc';
    ctx.font = '13px sans-serif';
    ctx.fillText('để bắt đầu vỗ cánh vượt ống!', CANVAS_W / 2, CANVAS_H / 2 + 18);
  }
}

export const FlappyBirdCanvas = memo(function FlappyBirdCanvas({
  publicSeed,
  config,
  isSubmitting,
  onFinishRun,
}: FlappyBirdCanvasProps) {
  const parsedCfg = useMemo(() => FlappyBirdConfigSchema.parse(config), [config]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onFinishRunRef = useRef(onFinishRun);

  useEffect(() => {
    onFinishRunRef.current = onFinishRun;
  }, [onFinishRun]);

  const [liveScore, setLiveScore] = useState(0);
  const [runPhase, setRunPhase] = useState<'ready' | 'playing' | 'crashed'>('ready');
  const phaseRef = useRef<'ready' | 'playing' | 'crashed'>('ready');

  const engineRef = useRef({
    birdY: CANVAS_H / 2,
    birdVy: 0,
    flaps: 0,
    score: 0,
    startedAtMs: 0,
    pipes: [] as { index: number; x: number; centerY: number; passed: boolean }[],
    nextPipeIdx: 0,
  });

  const triggerFlap = useCallback(() => {
    if (isSubmitting || phaseRef.current === 'crashed') return;
    const st = engineRef.current;
    if (phaseRef.current === 'ready') {
      st.birdY = CANVAS_H / 2;
      st.birdVy = -6.2;
      st.flaps = 1;
      st.score = 0;
      st.startedAtMs = performance.now();
      st.pipes = [
        {
          index: 0,
          x: CANVAS_W + 60,
          centerY: getFlappyPipeCenterY(publicSeed, 0),
          passed: false,
        },
        {
          index: 1,
          x: CANVAS_W + 60 + PIPE_SPACING,
          centerY: getFlappyPipeCenterY(publicSeed, 1),
          passed: false,
        },
      ];
      st.nextPipeIdx = 2;
      phaseRef.current = 'playing';
      setLiveScore(0);
      setRunPhase('playing');
      return;
    }

    st.birdVy = -6.2;
    st.flaps += 1;
  }, [isSubmitting, publicSeed]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'ArrowUp') {
        e.preventDefault();
        triggerFlap();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [triggerFlap]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const halfGap = parsedCfg.pipeGap / 2;

    // Static single-frame paint when waiting or crashed (0% idle CPU / battery usage)
    if (runPhase !== 'playing') {
      const st = engineRef.current;
      drawScene(ctx, st.birdY, st.pipes, halfGap, runPhase === 'ready');
      return;
    }

    let rafId = 0;
    let lastTime = performance.now();

    const finishCrash = () => {
      const st = engineRef.current;
      const durationMs = Math.max(150, Math.round(performance.now() - st.startedAtMs));
      phaseRef.current = 'crashed';
      setRunPhase('crashed');
      onFinishRunRef.current({
        score: st.score,
        flaps: st.flaps,
        clientDurationMs: durationMs,
      });
    };

    const renderLoop = (now: number) => {
      const dt = Math.min(2.0, (now - lastTime) / 16.667);
      lastTime = now;
      const st = engineRef.current;

      st.birdVy += 0.34 * dt;
      st.birdY += st.birdVy * dt;

      for (const pipe of st.pipes) {
        pipe.x -= parsedCfg.pipeSpeed * dt;
        if (!pipe.passed && pipe.x + PIPE_WIDTH < BIRD_X) {
          pipe.passed = true;
          st.score += 1;
          setLiveScore(st.score);
        }
      }

      const rightmost = st.pipes[st.pipes.length - 1];
      if (rightmost && rightmost.x < CANVAS_W - PIPE_SPACING) {
        const idx = st.nextPipeIdx;
        st.nextPipeIdx += 1;
        st.pipes.push({
          index: idx,
          x: rightmost.x + PIPE_SPACING,
          centerY: getFlappyPipeCenterY(publicSeed, idx),
          passed: false,
        });
      }
      if (st.pipes[0] && st.pipes[0].x < -PIPE_WIDTH - 20) {
        st.pipes.shift();
      }

      let crashedNow = false;
      if (st.birdY - BIRD_RADIUS < 0 || st.birdY + BIRD_RADIUS > CANVAS_H - 18) {
        crashedNow = true;
      } else {
        for (const pipe of st.pipes) {
          const withinX =
            BIRD_X + BIRD_RADIUS > pipe.x && BIRD_X - BIRD_RADIUS < pipe.x + PIPE_WIDTH;
          if (withinX) {
            const hitTop = st.birdY - BIRD_RADIUS < pipe.centerY - halfGap;
            const hitBottom = st.birdY + BIRD_RADIUS > pipe.centerY + halfGap;
            if (hitTop || hitBottom) {
              crashedNow = true;
              break;
            }
          }
        }
      }

      drawScene(ctx, st.birdY, st.pipes, halfGap, false);

      if (crashedNow) {
        finishCrash();
        return;
      }

      rafId = requestAnimationFrame(renderLoop);
    };

    rafId = requestAnimationFrame(renderLoop);
    return () => cancelAnimationFrame(rafId);
  }, [parsedCfg.pipeGap, parsedCfg.pipeSpeed, publicSeed, runPhase]);

  return (
    <div className="mx-auto max-w-[390px] space-y-3 rounded-2xl border border-slate-800 bg-slate-950/80 p-4 text-center">
      <div className="flex items-center justify-between px-1 text-sm">
        <span className="font-semibold text-slate-300">Điểm lượt này</span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/20 px-3 py-0.5 text-base font-extrabold text-amber-300">
          <Trophy className="h-4 w-4" />
          {liveScore}
        </span>
      </div>

      <canvas
        ref={canvasRef}
        width={CANVAS_W}
        height={CANVAS_H}
        onPointerDown={(e) => {
          e.preventDefault();
          triggerFlap();
        }}
        className="mx-auto w-full cursor-pointer touch-none select-none rounded-xl border border-slate-800"
      />

      {runPhase === 'crashed' && (
        <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/15 p-3 text-xs font-semibold text-indigo-200">
          {isSubmitting ? (
            <span className="inline-flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              Đang ghi nhận {liveScore} điểm lên bảng xếp hạng...
            </span>
          ) : (
            <span>Đã ghi nhận {liveScore} điểm cho lượt bay này!</span>
          )}
        </div>
      )}
    </div>
  );
});
