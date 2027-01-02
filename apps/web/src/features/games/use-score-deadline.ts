import { useEffect, useEffectEvent } from 'react';
import { computeServerRemainingMs } from '@/lib/server-clock';

// Leave a small delivery window. Only the server decides whether a result is on time.
export function useScoreDeadline(deadline: string | null | undefined, finish: () => void) {
  const onDue = useEffectEvent(finish);
  useEffect(() => {
    if (!deadline) return;
    let timer: number;
    function schedule() {
      const delay = computeServerRemainingMs(deadline) - 400;
      if (delay <= 0) onDue();
      else timer = window.setTimeout(schedule, Math.min(delay, 15_000));
    }
    timer = window.setTimeout(schedule, 0);
    return () => window.clearTimeout(timer);
  }, [deadline]);
}
