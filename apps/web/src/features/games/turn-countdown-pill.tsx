'use client';

import { Timer } from 'lucide-react';
import { memo } from 'react';
import { useServerCountdownSeconds } from '@/lib/server-clock';

interface TurnCountdownPillProps {
  readonly deadlineAt: string | null | undefined;
  readonly suffix?: string;
  readonly className?: string;
}

/**
 * Isolated leaf component so 1s turn timer ticks never re-render the entire game board or card hand.
 */
export const TurnCountdownPill = memo(function TurnCountdownPill({
  deadlineAt,
  suffix,
  className,
}: TurnCountdownPillProps) {
  const remaining = useServerCountdownSeconds(deadlineAt);
  if (!deadlineAt || remaining <= 0) return null;

  return (
    <span
      className={
        className ??
        `rounded-full px-2.5 py-0.5 font-mono text-xs font-extrabold ${
          remaining <= 5
            ? 'animate-pulse bg-rose-500/25 text-rose-300'
            : 'bg-amber-500/15 text-amber-300'
        }`
      }
    >
      <Timer className="mr-1 inline size-3.5" />
      {remaining}s{suffix ? ` ${suffix}` : ''}
    </span>
  );
});
