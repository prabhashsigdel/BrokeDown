import { useEffect, useRef, useState } from 'react';
import { BOARD_SIZE } from '@brokedown/shared';

/**
 * Smoothly walks player tokens to their new tile one step at a time.
 * Long or backward moves (teleports, "go to Detained") jump straight there.
 */
export function useAnimatedPositions(targets: Record<string, number>, stepMs = 140): Record<string, number> {
  const [shown, setShown] = useState<Record<string, number>>(targets);
  const targetsRef = useRef(targets);
  targetsRef.current = targets;

  // Browsers slow timers right down in background tabs, so walking there would leave
  // tokens (and the popups waiting for them) far behind. Jump straight to the target
  // while hidden, and when the tab comes back.
  useEffect(() => {
    const snap = () => {
      if (document.hidden) setShown({ ...targetsRef.current });
    };
    document.addEventListener('visibilitychange', snap);
    return () => document.removeEventListener('visibilitychange', snap);
  }, []);

  useEffect(() => {
    if (document.hidden) {
      setShown({ ...targets });
      return;
    }
    setShown((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const [id, target] of Object.entries(targets)) {
        const cur = prev[id];
        if (cur === undefined) {
          next[id] = target;
          changed = true;
          continue;
        }
        const forward = (target - cur + BOARD_SIZE) % BOARD_SIZE;
        if (forward > 12) {
          next[id] = target;
          changed = true;
        }
      }
      for (const id of Object.keys(prev)) {
        if (!(id in targets)) {
          delete next[id];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [targets]);

  useEffect(() => {
    const anyMoving = Object.entries(targets).some(([id, t]) => shown[id] !== undefined && shown[id] !== t);
    if (!anyMoving) return;
    const timer = window.setTimeout(() => {
      setShown((prev) => {
        const next = { ...prev };
        for (const [id, t] of Object.entries(targetsRef.current)) {
          const cur = prev[id];
          if (cur === undefined || cur === t) continue;
          next[id] = (cur + 1) % BOARD_SIZE;
        }
        return next;
      });
    }, stepMs);
    return () => window.clearTimeout(timer);
  }, [shown, targets, stepMs]);

  return shown;
}
