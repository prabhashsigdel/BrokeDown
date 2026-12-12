// Time source for the server. Production uses real time; tests use a sped-up
// clock so a 10-second auction passes in milliseconds without changing any rules.

export interface Clock {
  now(): number;
  setTimeout(fn: () => void, ms: number): NodeJS.Timeout;
  clearTimeout(handle: NodeJS.Timeout | null | undefined): void;
}

export const realClock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, Math.max(0, ms)),
  clearTimeout: (h) => {
    if (h) clearTimeout(h);
  },
};

/** A clock that runs `scale` times faster than real time. */
export function scaledClock(scale: number): Clock {
  const start = Date.now();
  return {
    now: () => start + Math.floor((Date.now() - start) * scale),
    setTimeout: (fn, ms) => setTimeout(fn, Math.max(0, Math.ceil(ms / scale))),
    clearTimeout: (h) => {
      if (h) clearTimeout(h);
    },
  };
}
