'use client';

import {
  type QuickReactionCode,
  type RoomReactionEvent,
  type SocketAck,
} from '@thanhgaming/contracts';
import {
  AlarmClock,
  Bomb,
  Flame,
  HandHeart,
  Laugh,
  Meh,
  Trophy,
  type LucideIcon,
} from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { playReactionSound } from '@/lib/sound-effects';

interface QuickReactionsBarProps {
  readonly roomId: string;
  readonly socket: Socket | null;
}

const REACTION_OPTIONS: readonly {
  readonly code: QuickReactionCode;
  readonly Icon: LucideIcon;
  readonly label: string;
}[] = [
  { code: 'laugh', Icon: Laugh, label: 'Haha' },
  { code: 'fire', Icon: Flame, label: 'Quá cháy' },
  { code: 'shock', Icon: Meh, label: 'Hú hồn' },
  { code: 'clap', Icon: HandHeart, label: 'Đỉnh' },
  { code: 'hurry', Icon: AlarmClock, label: 'Nhanh lên!' },
  { code: 'no_boom', Icon: Bomb, label: 'Đừng nổ!' },
  { code: 'gg', Icon: Trophy, label: 'Top 1!' },
];

const REACTION_META = new Map(REACTION_OPTIONS.map((r) => [r.code, r]));

export const QuickReactionsBar = memo(function QuickReactionsBar({
  roomId,
  socket,
}: QuickReactionsBarProps) {
  const [bubbles, setBubbles] = useState<readonly RoomReactionEvent[]>([]);
  const [cooldown, setCooldown] = useState(false);
  const [rateError, setRateError] = useState<string | null>(null);
  const cooldownTimerRef = useRef<number | null>(null);
  const bubbleTimersRef = useRef<Set<number>>(new Set());
  const errorTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const activeBubbleTimers = bubbleTimersRef.current;
    return () => {
      if (cooldownTimerRef.current !== null) window.clearTimeout(cooldownTimerRef.current);
      if (errorTimerRef.current !== null) window.clearTimeout(errorTimerRef.current);
      for (const tid of activeBubbleTimers) {
        window.clearTimeout(tid);
      }
      activeBubbleTimers.clear();
    };
  }, []);

  useEffect(() => {
    if (!socket) return;
    const onReaction = (evt: RoomReactionEvent) => {
      if (evt.roomId !== roomId) return;
      playReactionSound();
      setBubbles((prev) => [...prev.slice(-5), evt]);
      const tid = window.setTimeout(() => {
        bubbleTimersRef.current.delete(tid);
        setBubbles((prev) => prev.filter((item) => item.id !== evt.id));
      }, 3_200);
      bubbleTimersRef.current.add(tid);
    };
    socket.on('room:reaction', onReaction);
    return () => {
      socket.off('room:reaction', onReaction);
    };
  }, [roomId, socket]);

  const sendReaction = (code: QuickReactionCode) => {
    if (!socket?.connected || cooldown) return;
    setRateError(null);
    setCooldown(true);
    if (cooldownTimerRef.current !== null) window.clearTimeout(cooldownTimerRef.current);
    cooldownTimerRef.current = window.setTimeout(() => setCooldown(false), 2_000);

    socket.emit('room:reaction', { roomId, code }, (ack?: SocketAck<RoomReactionEvent>) => {
      if (ack && !ack.ok) {
        setRateError(ack.error.message);
        if (errorTimerRef.current !== null) window.clearTimeout(errorTimerRef.current);
        errorTimerRef.current = window.setTimeout(() => setRateError(null), 2_500);
      }
    });
  };

  return (
    <div className="space-y-2">
      {/* Floating reaction toast strip */}
      {bubbles.length > 0 && (
        <div
          aria-live="polite"
          className="flex flex-wrap items-center gap-2 rounded-2xl border border-indigo-500/30 bg-indigo-950/35 px-3.5 py-2"
        >
          {bubbles.map((b) => {
            const meta = REACTION_META.get(b.code);
            return (
              <span
                key={b.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/40 bg-slate-900/90 px-3 py-1 text-xs font-bold text-white shadow-md"
              >
                {meta && <meta.Icon className="size-4 text-indigo-300" />}
                <span className="text-indigo-200">{b.displayName}:</span>
                <span>{meta?.label ?? b.code}</span>
              </span>
            );
          })}
        </div>
      )}

      {/* Reaction trigger bar */}
      <div className="flex flex-wrap items-center justify-center gap-1 sm:gap-1.5 rounded-2xl border border-slate-800/80 bg-slate-950/60 px-1 py-2">
        <span className="mr-1 hidden sm:block text-[11px] font-semibold text-slate-400">
          Thả cảm xúc:
        </span>
        {REACTION_OPTIONS.map((opt) => (
          <button
            key={opt.code}
            aria-label={opt.label}
            title={opt.label}
            type="button"
            disabled={!socket?.connected || cooldown}
            onClick={() => sendReaction(opt.code)}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-700/80 bg-slate-900 justify-center min-h-10 min-w-9 sm:px-2.5 text-[11px] font-bold text-slate-200 transition hover:border-indigo-400/60 hover:bg-indigo-500/15 hover:text-white active:scale-95 disabled:opacity-45"
          >
            <opt.Icon className="size-4 text-indigo-200" />
            <span className="hidden sm:inline">{opt.label}</span>
          </button>
        ))}
        {rateError && <span className="ml-2 text-[11px] text-rose-300">{rateError}</span>}
      </div>
    </div>
  );
});
