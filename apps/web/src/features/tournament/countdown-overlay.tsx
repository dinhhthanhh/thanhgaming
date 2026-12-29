'use client';

import type { StageCountdownEvent } from '@thanhgaming/contracts';
import { memo, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { computeServerRemainingMs, recordServerNow } from '@/lib/server-clock';
import { playComboSound, playTickSound } from '@/lib/sound-effects';

interface CountdownOverlayProps {
  readonly socket: Socket | null;
  readonly stageId: string | null;
  readonly scheduledStartAt: string | null;
}

export const CountdownOverlay = memo(function CountdownOverlay({
  socket,
  stageId,
  scheduledStartAt,
}: CountdownOverlayProps) {
  const [socketTarget, setSocketTarget] = useState<{
    readonly stageId: string;
    readonly scheduledStartAt: string;
  } | null>(null);
  const [display, setDisplay] = useState<string | null>(null);
  const lastSpokenRef = useRef<string | null>(null);

  const effectiveTarget =
    socketTarget && socketTarget.stageId === stageId
      ? socketTarget.scheduledStartAt
      : scheduledStartAt;

  useEffect(() => {
    if (!socket) return;
    const onCountdown = (evt: StageCountdownEvent) => {
      recordServerNow(evt.serverNow);
      setSocketTarget({ stageId: evt.stageId, scheduledStartAt: evt.scheduledStartAt });
    };
    socket.on('stage:countdown', onCountdown);
    return () => {
      socket.off('stage:countdown', onCountdown);
    };
  }, [socket]);

  useEffect(() => {
    if (!effectiveTarget) return;
    let goTimer: number | null = null;

    const tick = () => {
      const rem = computeServerRemainingMs(effectiveTarget);
      if (rem > 4_500) {
        setDisplay(null);
        return;
      }
      if (rem > 0) {
        const sec = Math.min(3, Math.max(1, Math.ceil(rem / 1000)));
        const label = String(sec);
        if (lastSpokenRef.current !== `${effectiveTarget}:${label}`) {
          lastSpokenRef.current = `${effectiveTarget}:${label}`;
          playTickSound();
        }
        setDisplay(label);
        return;
      }
      // Just hit 0: flash CHIẾN! briefly if we were actually counting down this target
      if (lastSpokenRef.current && lastSpokenRef.current.startsWith(`${effectiveTarget}:`)) {
        if (lastSpokenRef.current !== `${effectiveTarget}:GO`) {
          lastSpokenRef.current = `${effectiveTarget}:GO`;
          playComboSound(3);
          setDisplay('CHIẾN!');
          goTimer = window.setTimeout(() => {
            setDisplay(null);
            setSocketTarget(null);
          }, 700);
        }
      } else {
        setDisplay(null);
      }
      window.clearInterval(intervalId);
    };

    const intervalId = window.setInterval(tick, 120);
    // Schedule immediate tick outside synchronous effect body
    const initTimer = window.setTimeout(tick, 0);

    return () => {
      window.clearTimeout(initTimer);
      if (goTimer !== null) window.clearTimeout(goTimer);
      window.clearInterval(intervalId);
    };
  }, [effectiveTarget]);

  if (!display) return null;

  return (
    <div
      role="status"
      aria-live="assertive"
      className={`fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] ${
        display === 'CHIẾN!' ? 'pointer-events-none' : 'pointer-events-auto'
      }`}
    >
      <div className="flex flex-col items-center gap-2 rounded-3xl border border-indigo-400/50 bg-slate-900/90 px-12 py-8 shadow-2xl shadow-indigo-950/70">
        <span className="text-xs font-bold uppercase tracking-[0.25em] text-indigo-300">
          Chuẩn bị vào trận
        </span>
        <span
          key={display}
          className={`animate-pulse text-6xl font-black tracking-tight sm:text-7xl ${
            display === 'CHIẾN!' ? 'text-emerald-400' : 'text-amber-300'
          }`}
        >
          {display}
        </span>
      </div>
    </div>
  );
});
