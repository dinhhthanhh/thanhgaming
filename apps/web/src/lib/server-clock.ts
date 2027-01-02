'use client';

import { useEffect, useState } from 'react';

let serverClockOffsetMs = 0;

/**
 * Updates the estimated offset (`serverNow - clientNow`) so countdown timers
 * remain accurate even when a player's device clock is skewed by seconds/minutes.
 */
export function recordServerNow(
  serverNowIso: string | null | undefined,
  clientNowMs = Date.now(),
): void {
  if (!serverNowIso) return;
  const parsedMs = Date.parse(serverNowIso);
  if (Number.isFinite(parsedMs)) {
    serverClockOffsetMs = parsedMs - clientNowMs;
  }
}

function getEstimatedServerNowMs(clientNowMs = Date.now()): number {
  return clientNowMs + serverClockOffsetMs;
}

export function computeServerRemainingMs(
  deadlineIso: string | null | undefined,
  clientNowMs = Date.now(),
): number {
  if (!deadlineIso) return 0;
  const deadlineMs = Date.parse(deadlineIso);
  if (!Number.isFinite(deadlineMs)) return 0;
  return Math.max(0, deadlineMs - getEstimatedServerNowMs(clientNowMs));
}

// Only rerender the arena when play opens or closes, not on every clock tick.
export function useServerTimeReached(target: string | null | undefined): boolean {
  const [reached, setReached] = useState<string | null>(null);
  useEffect(() => {
    if (!target || target === reached) return;
    const timer = window.setTimeout(() => setReached(target), computeServerRemainingMs(target));
    return () => window.clearTimeout(timer);
  }, [target, reached]);
  return Boolean(target && (target === reached || computeServerRemainingMs(target) === 0));
}

export function useServerCountdownSeconds(deadlineIso: string | null | undefined): number {
  const [entry, setEntry] = useState<{
    readonly deadline: string;
    readonly seconds: number;
  } | null>(() =>
    deadlineIso
      ? {
          deadline: deadlineIso,
          seconds: Math.ceil(computeServerRemainingMs(deadlineIso) / 1000),
        }
      : null,
  );

  useEffect(() => {
    if (!deadlineIso) {
      return;
    }
    const updateNow = () => {
      const next = Math.ceil(computeServerRemainingMs(deadlineIso) / 1000);
      setEntry((prev) =>
        prev && prev.deadline === deadlineIso && prev.seconds === next
          ? prev
          : { deadline: deadlineIso, seconds: next },
      );
      if (next <= 0) {
        clearInterval(timer);
      }
    };
    const timer = setInterval(updateNow, 250);
    return () => clearInterval(timer);
  }, [deadlineIso]);

  if (!deadlineIso) return 0;
  if (entry && entry.deadline === deadlineIso) {
    return entry.seconds;
  }
  return Math.ceil(computeServerRemainingMs(deadlineIso) / 1000);
}
