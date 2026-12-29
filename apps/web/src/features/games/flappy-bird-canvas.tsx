'use client';

import { FlappyBirdConfigSchema, getFlappyPipeCenterY } from '@thanhgaming/contracts';
import { AlertCircle, Loader2, RotateCcw, Trophy } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { computeServerRemainingMs } from '@/lib/server-clock';
import { playBoomSound, playComboSound, playMoveSound } from '@/lib/sound-effects';

interface FlappyBirdCanvasProps {
  readonly publicSeed: string;
  readonly config: Record<string, unknown>;
  readonly deadlineAt?: string | null;
  readonly isSubmitting: boolean;
  readonly submitError?: string | null;
  readonly onRetrySubmit?: () => void;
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
  skyGrad: CanvasGradient | string,
  birdY: number,
  birdVy: number,
  pipes: readonly { x: number; centerY: number }[],
  halfGap: number,
  showReadyOverlay: boolean,
): void {
  // Cached sky gradient
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // Subtle ambient stars
  ctx.fillStyle = 'rgba(226, 232, 240, 0.35)';
  for (let i = 0; i < 14; i += 1) {
    ctx.fillRect((i * 53) % CANVAS_W, (i * 37) % 190, 2, 2);
  }

  // Shaded pipes with lip caps
  for (const pipe of pipes) {
    const topH = Math.max(0, pipe.centerY - halfGap);
    const bottomY = pipe.centerY + halfGap;
    const bodyGrad = ctx.createLinearGradient(pipe.x, 0, pipe.x + PIPE_WIDTH, 0);
    bodyGrad.addColorStop(0, '#059669');
    bodyGrad.addColorStop(0.35, '#34d399');
    bodyGrad.addColorStop(1, '#047857');
    ctx.fillStyle = bodyGrad;

    ctx.fillRect(pipe.x, 0, PIPE_WIDTH, topH);
    ctx.fillRect(pipe.x, bottomY, PIPE_WIDTH, CANVAS_H - 18 - bottomY);

    ctx.fillStyle = '#10b981';
    if (topH > 12) {
      ctx.fillRect(pipe.x - 4, topH - 12, PIPE_WIDTH + 8, 12);
    }
    ctx.fillRect(pipe.x - 4, bottomY, PIPE_WIDTH + 8, 12);
  }

  // Ground strip
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, CANVAS_H - 18, CANVAS_W, 18);
  ctx.fillStyle = '#334155';
  ctx.fillRect(0, CANVAS_H - 18, CANVAS_W, 3);

  // Rotated bird with eye, wing & beak
  const tilt = Math.max(-0.5, Math.min(1.05, birdVy * 0.085));
  ctx.save();
  ctx.translate(BIRD_X, birdY);
  ctx.rotate(tilt);

  ctx.beginPath();
  ctx.arc(0, 0, BIRD_RADIUS, 0, Math.PI * 2);
  ctx.fillStyle = '#fbbf24';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#fef3c7';
  ctx.stroke();

  // Wing
  ctx.beginPath();
  ctx.ellipse(-4, 2, 7, 4, -0.25, 0, Math.PI * 2);
  ctx.fillStyle = '#f59e0b';
  ctx.fill();

  // Eye
  ctx.beginPath();
  ctx.arc(5, -4, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(6.2, -4, 1.5, 0, Math.PI * 2);
  ctx.fillStyle = '#0f172a';
  ctx.fill();

  // Beak
  ctx.beginPath();
  ctx.moveTo(11, -2);
  ctx.lineTo(19, 2);
  ctx.lineTo(11, 5);
  ctx.closePath();
  ctx.fillStyle = '#fb7185';
  ctx.fill();

  ctx.restore();

  if (showReadyOverlay) {
    ctx.fillStyle = 'rgba(9, 13, 22, 0.62)';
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
  deadlineAt,
  isSubmitting,
  submitError,
  onRetrySubmit,
  onFinishRun,
}: FlappyBirdCanvasProps) {
  const parsedCfg = useMemo(() => FlappyBirdConfigSchema.parse(config), [config]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const skyGradRef = useRef<CanvasGradient | string>('#0b1530');
  const onFinishRunRef = useRef(onFinishRun);
  const deadlineAtRef = useRef(deadlineAt ?? null);

  useEffect(() => {
    onFinishRunRef.current = onFinishRun;
  }, [onFinishRun]);

  useEffect(() => {
    deadlineAtRef.current = deadlineAt ?? null;
  }, [deadlineAt]);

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
    playMoveSound();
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
      if (e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'Space' || e.code === 'ArrowUp') {
        e.preventDefault();
        triggerFlap();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [triggerFlap]);

  // Initialize HiDPI backing store and sky gradient once on mount
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
    canvas.width = CANVAS_W * dpr;
    canvas.height = CANVAS_H * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctxRef.current = ctx;

    const sky = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
    sky.addColorStop(0, '#0b1530');
    sky.addColorStop(0.7, '#122449');
    sky.addColorStop(1, '#182f5c');
    skyGradRef.current = sky;
  }, []);

  // Auto-submit score 0 right before deadline if player never flapped in 'ready' phase
  useEffect(() => {
    if (!deadlineAt || runPhase !== 'ready') return;
    const timer = window.setInterval(() => {
      if (phaseRef.current !== 'ready') {
        window.clearInterval(timer);
        return;
      }
      if (computeServerRemainingMs(deadlineAt) <= 300) {
        window.clearInterval(timer);
        phaseRef.current = 'crashed';
        setRunPhase('crashed');
        onFinishRunRef.current({ score: 0, flaps: 0, clientDurationMs: 200 });
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [deadlineAt, runPhase]);

  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;

    const halfGap = parsedCfg.pipeGap / 2;

    if (runPhase !== 'playing') {
      const st = engineRef.current;
      drawScene(
        ctx,
        skyGradRef.current,
        st.birdY,
        st.birdVy,
        st.pipes,
        halfGap,
        runPhase === 'ready',
      );
      return;
    }

    let rafId = 0;
    let lastTime = performance.now();

    const finishRunNow = (playCrashSfx: boolean) => {
      if (phaseRef.current === 'crashed') return;
      const st = engineRef.current;
      const durationMs = Math.max(150, Math.round(performance.now() - st.startedAtMs));
      phaseRef.current = 'crashed';
      if (playCrashSfx) {
        playBoomSound();
      }
      setRunPhase('crashed');
      onFinishRunRef.current({
        score: st.score,
        flaps: st.flaps,
        clientDurationMs: durationMs,
      });
    };

    const renderLoop = (now: number) => {
      // Auto-submit live score right before stage deadline hits 00:00
      if (deadlineAtRef.current && computeServerRemainingMs(deadlineAtRef.current) <= 300) {
        finishRunNow(false);
        return;
      }

      const dt = Math.max(0, Math.min(2.0, (now - lastTime) / 16.667));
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
          playComboSound(1);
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

      drawScene(ctx, skyGradRef.current, st.birdY, st.birdVy, st.pipes, halfGap, false);

      if (crashedNow) {
        finishRunNow(true);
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
        style={{ width: '100%', maxWidth: CANVAS_W, aspectRatio: `${CANVAS_W}/${CANVAS_H}` }}
        onPointerDown={(e) => {
          e.preventDefault();
          triggerFlap();
        }}
        className="mx-auto w-full cursor-pointer touch-none select-none rounded-xl border border-slate-800"
      />

      {runPhase === 'crashed' &&
        (isSubmitting ? (
          <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/15 p-3 text-xs font-semibold text-indigo-200">
            <span className="inline-flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              Đang ghi nhận {liveScore} điểm lên bảng xếp hạng...
            </span>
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
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/15 p-3 text-xs font-semibold text-emerald-200">
            Đã ghi nhận {liveScore} điểm cho lượt bay này!
          </div>
        ))}
    </div>
  );
});
