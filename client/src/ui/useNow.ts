import { useEffect, useState } from 'react';
import { serverNow } from '../net/store';

/** Re-renders every `intervalMs` and returns the current server time. */
export function useServerNow(intervalMs = 250, active = true): number {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setNow(serverNow()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs, active]);
  return now;
}

export function secondsLeft(deadline: number, now: number): number {
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}
