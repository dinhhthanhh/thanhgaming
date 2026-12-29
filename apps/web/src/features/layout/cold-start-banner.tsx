'use client';

import { CheckCircle2, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';

export function ColdStartBanner() {
  const [phase, setPhase] = useState<'hidden' | 'waking' | 'ready'>('hidden');
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let probeController: AbortController | null = null;
    let slowTimer: number | null = null;
    let retryTimer: number | null = null;
    let hideTimer: number | null = null;
    let tickTimer: number | null = null;
    const startedAt = Date.now();

    const startTicker = () => {
      if (tickTimer !== null) return;
      tickTimer = window.setInterval(() => {
        if (!cancelled) {
          setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
        }
      }, 1_000);
    };

    const probe = async () => {
      if (cancelled) return;
      probeController?.abort();
      probeController = new AbortController();
      if (slowTimer !== null) window.clearTimeout(slowTimer);
      slowTimer = window.setTimeout(() => {
        if (!cancelled) {
          setPhase('waking');
          startTicker();
        }
      }, 2_200);

      try {
        const res = await fetch('/api/v1/health/live', {
          method: 'GET',
          cache: 'no-store',
          signal: probeController.signal,
        });
        if (slowTimer !== null) window.clearTimeout(slowTimer);
        if (cancelled) return;

        if (res.ok) {
          setPhase((prev) => {
            if (prev === 'waking') {
              hideTimer = window.setTimeout(() => {
                if (!cancelled) setPhase('hidden');
              }, 2_500);
              return 'ready';
            }
            return 'hidden';
          });
          if (tickTimer !== null) {
            window.clearInterval(tickTimer);
            tickTimer = null;
          }
          return;
        }
      } catch {
        if (slowTimer !== null) window.clearTimeout(slowTimer);
      }

      if (cancelled) return;
      setPhase('waking');
      startTicker();
      retryTimer = window.setTimeout(() => {
        void probe();
      }, 4_000);
    };

    const kickOff = window.setTimeout(() => {
      void probe();
    }, 0);

    return () => {
      cancelled = true;
      probeController?.abort();
      window.clearTimeout(kickOff);
      if (slowTimer !== null) window.clearTimeout(slowTimer);
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      if (hideTimer !== null) window.clearTimeout(hideTimer);
      if (tickTimer !== null) window.clearInterval(tickTimer);
    };
  }, []);

  if (phase === 'hidden') return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`border-b px-4 py-2 text-center text-xs font-semibold transition ${
        phase === 'ready'
          ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-200'
          : 'border-amber-500/30 bg-amber-500/15 text-amber-100'
      }`}
    >
      {phase === 'ready' ? (
        <span className="inline-flex items-center gap-1.5">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
          Máy chủ đã thức dậy! Chúc cả nhà chơi vui vẻ!
        </span>
      ) : (
        <span className="inline-flex flex-wrap items-center justify-center gap-2">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-300" />
          <span>
            Máy chủ miễn phí đang khởi động lại sau giấc ngủ (khoảng 30–50s)... Tự động kết nối lại
            ngay khi sẵn sàng{elapsedSec > 0 ? ` (${elapsedSec}s)` : ''}.
          </span>
        </span>
      )}
    </div>
  );
}
