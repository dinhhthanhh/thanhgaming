'use client';

import { FlappyBirdConfigSchema, getFlappyPipeCenterY } from '@thanhgaming/contracts';
import { Trophy } from 'lucide-react';
import { AttemptFeedback, type AttemptFeedbackProps } from './attempt-feedback';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useScoreDeadline } from './use-score-deadline';
import { BIRD_X, BIRD_RADIUS, PIPE_WIDTH, touchesPipe, clearedPipe } from './flight';
import { playBoomSound, playComboSound, playMoveSound } from '@/lib/sound-effects';

interface FlappyBirdCanvasProps extends AttemptFeedbackProps {
  readonly publicSeed: string;
  readonly config: Record<string, unknown>;
  readonly deadlineAt?: string | null;
  readonly onFinishRun: (submission: {
    score: number;
    flaps: number;
    clientDurationMs: number;
  }) => void;
}

const CANVAS_W = 360;
const CANVAS_H = 420;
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

  ctx.fillStyle = '#ffefba';
  ctx.beginPath();
  ctx.arc(286, 68, 25, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#283765';
  ctx.beginPath();
  ctx.moveTo(0, 343);
  ctx.lineTo(76, 256);
  ctx.lineTo(170, 350);
  ctx.lineTo(253, 270);
  ctx.lineTo(360, 331);
  ctx.lineTo(360, 405);
  ctx.lineTo(0, 405);
  ctx.fill();
  ctx.fillStyle = '#172345';
  ctx.beginPath();
  ctx.moveTo(0, 360);
  ctx.quadraticCurveTo(135, 280, 262, 370);
  ctx.lineTo(360, 317);
  ctx.lineTo(360, 405);
  ctx.lineTo(0, 405);
  ctx.fill();

  // Keep the visible lips inside the collision bounds.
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
      ctx.fillRect(pipe.x, topH - 12, PIPE_WIDTH, 12);
    }
    ctx.fillRect(pipe.x, bottomY, PIPE_WIDTH, 12);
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
    ctx.fillStyle = 'rgba(9, 13, 22, 0.40)';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Chạm để cất cánh', CANVAS_W / 2, CANVAS_H / 2 - 55);
    ctx.fillStyle = '#a5b4fc';
    ctx.font = '13px sans-serif';
    ctx.fillText('Hoặc nhấn phím cách · Mỗi cặp ống +1', CANVAS_W / 2, CANVAS_H / 2 - 30);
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
      if (
        e.repeat ||
        e.defaultPrevented ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        phaseRef.current === 'crashed'
      )
        return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.closest('button, summary, a') ||
          target.tagName === 'INPUT' ||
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
    sky.addColorStop(0.5, '#5645a2');
    sky.addColorStop(0.85, '#fd9487');
    skyGradRef.current = sky;
  }, []);

  const finishRunNow = useCallback((crash: boolean) => {
    if (phaseRef.current === 'crashed') return;
    const st = engineRef.current;
    const duration = st.startedAtMs ? performance.now() - st.startedAtMs : 0;
    phaseRef.current = 'crashed';
    if (crash) playBoomSound();
    setRunPhase('crashed');
    onFinishRunRef.current({
      score: st.score,
      flaps: st.flaps,
      clientDurationMs: Math.max(150, Math.round(duration)),
    });
  }, []);
  useScoreDeadline(runPhase === 'crashed' ? null : deadlineAt, () => finishRunNow(false));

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

    const renderLoop = (now: number) => {
      if (phaseRef.current !== 'playing') return;
      const dt = Math.max(0, Math.min(2.0, (now - lastTime) / 16.667));
      lastTime = now;
      const st = engineRef.current;

      st.birdVy += 0.34 * dt;
      st.birdY += st.birdVy * dt;

      for (const pipe of st.pipes) {
        pipe.x -= parsedCfg.pipeSpeed * dt;
        if (!pipe.passed && clearedPipe(pipe.x)) {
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
          if (touchesPipe(pipe.x, pipe.centerY, halfGap, st.birdY)) {
            crashedNow = true;
            break;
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
  }, [parsedCfg.pipeGap, parsedCfg.pipeSpeed, publicSeed, runPhase, finishRunNow]);

  return (
    <div className="mx-auto max-w-[min(390px,62svh)] space-y-3 rounded-2xl border border-slate-800 bg-slate-950/80 p-4 text-center">
      <div className="flex items-center justify-between px-1 text-sm">
        <span className="font-semibold text-slate-300">Điểm lượt này</span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/20 px-3 py-0.5 text-base font-extrabold text-amber-300">
          <Trophy className="h-4 w-4" />
          {liveScore}
        </span>
      </div>

      <canvas
        ref={canvasRef}
        tabIndex={0}
        aria-label="Chạm hoặc nhấn phím cách để vỗ cánh"
        style={{ width: '100%', maxWidth: CANVAS_W, aspectRatio: `${CANVAS_W}/${CANVAS_H}` }}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return;
          e.preventDefault();
          e.currentTarget.focus({ preventScroll: true });
          triggerFlap();
        }}
        className="mx-auto w-full cursor-pointer touch-none select-none rounded-xl border border-slate-800"
      />

      {runPhase === 'crashed' && (
        <AttemptFeedback
          isSubmitting={isSubmitting}
          submitError={submitError}
          onRetrySubmit={onRetrySubmit}
        />
      )}
    </div>
  );
});
