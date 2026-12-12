import type { GameState } from './types.js';

/**
 * Seeded PRNG (mulberry32). The generator state lives in `state.rng`, so a game
 * can be replayed exactly and the state stays plain serializable data.
 */
export function nextRandom(state: { rng: number }): number {
  let t = (state.rng = (state.rng + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Integer in [min, max] inclusive. */
export function randInt(state: { rng: number }, min: number, max: number): number {
  return min + Math.floor(nextRandom(state) * (max - min + 1));
}

export function rollDie(state: GameState): number {
  return randInt(state, 1, 6);
}

export function pick<T>(state: { rng: number }, items: readonly T[]): T {
  if (items.length === 0) throw new Error('pick() from empty list');
  return items[randInt(state, 0, items.length - 1)] as T;
}

export function pickWeighted<T>(state: { rng: number }, items: readonly T[], weight: (item: T) => number): T {
  const total = items.reduce((sum, item) => sum + weight(item), 0);
  if (items.length === 0 || total <= 0) throw new Error('pickWeighted() with no weight');
  let r = nextRandom(state) * total;
  for (const item of items) {
    r -= weight(item);
    if (r < 0) return item;
  }
  return items[items.length - 1] as T;
}

export function shuffle<T>(state: { rng: number }, items: readonly T[]): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = randInt(state, 0, i);
    const tmp = out[i] as T;
    out[i] = out[j] as T;
    out[j] = tmp;
  }
  return out;
}

/** Turn an arbitrary string seed into a 32-bit integer seed. */
export function seedFromString(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
