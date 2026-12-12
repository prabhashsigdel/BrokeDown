import {
  MAX_CARDS,
  STOCK_MAX_PRICE,
  STOCK_MIN_PRICE,
  applyAction,
  botAction,
  createGame,
  groupOf,
  isOwnable,
  nextRandom,
  nextWakeTime,
  tick,
  type Action,
  type GameSettings,
  type GameState,
  type NewPlayer,
  type PlayerId,
} from '../src/index.js';

export const T0 = 1_000_000;

export function players(n: number, opts: { bots?: boolean } = {}): NewPlayer[] {
  const names = ['Ana', 'Bo', 'Cy', 'Di', 'Ed', 'Fay'];
  const colors = ['#e11d48', '#2563eb', '#16a34a', '#ca8a04', '#9333ea', '#0891b2'];
  return Array.from({ length: n }, (_, i) => ({
    id: `p${i + 1}`,
    name: names[i] ?? `P${i + 1}`,
    color: colors[i] ?? '#000000',
    isBot: !!opts.bots,
    botLevel: i % 2 === 0 ? 'normal' : 'easy',
  }));
}

/**
 * A game with a fixed turn order p1, p2, ... and no starting cards, so tests
 * control everything.
 */
export function setupGame(n = 2, settings: Partial<GameSettings> = {}, seed = 42): GameState {
  const s = createGame({ id: 'g1', players: players(n), settings, seed, now: T0 });
  s.order = s.players.map((p) => p.id);
  s.turn.playerId = 'p1';
  for (const p of s.players) p.cards = [];
  s.log = [];
  s.deadline = null;
  return s;
}

/** Apply an action and expect it to succeed. */
export function act(state: GameState, playerId: PlayerId, action: Action, now = T0): GameState {
  const res = applyAction(state, playerId, action, now);
  if (!res.ok) throw new Error(`Action ${action.type} by ${playerId} failed: ${res.error}`);
  checkInvariants(res.state);
  return res.state;
}

/** Apply an action and expect it to fail; returns the error. */
export function actFail(state: GameState, playerId: PlayerId, action: Action, now = T0): string {
  const res = applyAction(state, playerId, action, now);
  if (res.ok) throw new Error(`Expected ${action.type} by ${playerId} to fail, but it succeeded`);
  return res.error;
}

function dieFrom(rng: { rng: number }): number {
  return 1 + Math.floor(nextRandom(rng) * 6);
}

/** Set the RNG so the next dice rolls come out as given (pairs in order). */
export function forceDice(state: GameState, ...dice: number[]): void {
  for (let seed = 1; seed < 50_000_000; seed++) {
    const probe = { rng: seed };
    let ok = true;
    for (const d of dice) {
      if (dieFrom(probe) !== d) {
        ok = false;
        break;
      }
    }
    if (ok) {
      state.rng = seed;
      return;
    }
  }
  throw new Error(`Could not force dice ${dice.join(',')}`);
}

export function give(state: GameState, playerId: PlayerId, tiles: number[]): void {
  for (const t of tiles) {
    const ts = state.tiles[t];
    if (!ts) throw new Error('bad tile');
    ts.owner = playerId;
  }
}

export function player(state: GameState, id: PlayerId) {
  const p = state.players.find((x) => x.id === id);
  if (!p) throw new Error(`no player ${id}`);
  return p;
}

/** Minimal fast assertion helpers (vitest's expect is too slow to call ~1M times). */
function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(`Invariant violated: ${msg}`);
}
function ex(actual: unknown, msg = '') {
  return {
    toBe: (v: unknown) => assert(Object.is(actual, v), `${msg} expected ${JSON.stringify(actual)} to be ${JSON.stringify(v)}`),
    not: {
      toBe: (v: unknown) => assert(!Object.is(actual, v), `${msg} expected ${JSON.stringify(actual)} not to be ${JSON.stringify(v)}`),
      toBeNull: () => assert(actual !== null, `${msg} expected not null`),
    },
    toBeNull: () => assert(actual === null, `${msg} expected null, got ${JSON.stringify(actual)}`),
    toBeDefined: () => assert(actual !== undefined, `${msg} expected defined`),
    toBeGreaterThan: (v: number) => assert((actual as number) > v, `${msg} expected ${String(actual)} > ${v}`),
    toBeGreaterThanOrEqual: (v: number) => assert((actual as number) >= v, `${msg} expected ${String(actual)} >= ${v}`),
    toBeLessThan: (v: number) => assert((actual as number) < v, `${msg} expected ${String(actual)} < ${v}`),
    toBeLessThanOrEqual: (v: number) => assert((actual as number) <= v, `${msg} expected ${String(actual)} <= ${v}`),
  };
}

/** Rule invariants that must hold after every single action. */
export function checkInvariants(s: GameState): void {
  const activeIds = new Set(s.players.filter((p) => p.status === 'active').map((p) => p.id));
  for (const p of s.players) {
    ex(Number.isInteger(p.cash), `${p.name} cash is an integer`).toBe(true);
    ex(p.cash, `${p.name} cash >= 0`).toBeGreaterThanOrEqual(0);
    ex(p.cards.length, `${p.name} card limit`).toBeLessThanOrEqual(MAX_CARDS);
    ex(p.shares).toBeGreaterThanOrEqual(0);
    ex(p.position).toBeGreaterThanOrEqual(0);
    ex(p.position).toBeLessThan(40);
    if (p.status !== 'active') {
      ex(p.cash, `${p.name} (out) has no cash`).toBe(0);
      ex(p.cards.length).toBe(0);
      ex(p.shares).toBe(0);
    }
  }
  s.tiles.forEach((t, i) => {
    if (!isOwnable(i)) {
      ex(t.owner).toBeNull();
      return;
    }
    if (t.owner) ex(activeIds.has(t.owner), `tile ${i} owner is active`).toBe(true);
    ex(t.level).toBeGreaterThanOrEqual(0);
    ex(t.level).toBeLessThanOrEqual(5);
    if (t.level > 0) {
      ex(t.owner).not.toBeNull();
      ex(groupOf(i).every((j) => s.tiles[j]?.owner === t.owner), `tile ${i} with buildings: owner holds region`).toBe(true);
      ex(groupOf(i).some((j) => s.tiles[j]?.mortgaged), `tile ${i}: no mortgages in a built region`).toBe(false);
    }
    if (t.mortgaged) ex(t.owner).not.toBeNull();
    if (!t.owner) {
      ex(t.level).toBe(0);
      ex(t.mortgaged).toBe(false);
      ex(t.leaseId).toBeNull();
    }
    if (t.leaseId) {
      const lease = s.leases.find((l) => l.id === t.leaseId);
      ex(lease, `tile ${i} lease exists`).toBeDefined();
      ex(lease?.status).not.toBe('offered');
      ex(lease?.tile).toBe(i);
      ex(lease?.ownerId).toBe(t.owner);
    }
  });
  for (const l of s.leases) {
    ex(activeIds.has(l.ownerId), 'lease owner active').toBe(true);
    ex(activeIds.has(l.tenantId), 'lease tenant active').toBe(true);
    ex(l.ownerId).not.toBe(l.tenantId);
    if (l.status !== 'offered') ex(s.tiles[l.tile]?.leaseId).toBe(l.id);
  }
  for (const d of s.debts) {
    ex(activeIds.has(d.debtorId), 'debtor active').toBe(true);
    ex(d.amount).toBeGreaterThan(0);
  }
  for (const t of s.trades) {
    ex(activeIds.has(t.fromId)).toBe(true);
    ex(activeIds.has(t.toId)).toBe(true);
  }
  ex(s.stock.price).toBeGreaterThanOrEqual(STOCK_MIN_PRICE);
  ex(s.stock.price).toBeLessThanOrEqual(STOCK_MAX_PRICE);
  if (s.phase === 'playing') {
    ex(activeIds.has(s.turn.playerId), 'current player is active').toBe(true);
    if (s.pending) ex(activeIds.has(s.pending.playerId), 'pending player active').toBe(true);
    if (s.auction) {
      ex(isOwnable(s.auction.tile)).toBe(true);
      if (s.auction.sellerId) ex(s.tiles[s.auction.tile]?.owner).toBe(s.auction.sellerId);
      else ex(s.tiles[s.auction.tile]?.owner).toBeNull();
    }
    ex(s.round).toBeGreaterThanOrEqual(1);
    if (s.settings.maxRounds > 0) ex(s.round).toBeLessThanOrEqual(s.settings.maxRounds);
  } else {
    ex(s.standings).not.toBeNull();
    ex(s.winnerId).not.toBeNull();
  }
}

export interface SimResult {
  state: GameState;
  actions: number;
  ticks: number;
  /** Times a bot needed its safety timer because it did not act on its own. */
  botStalls: number;
}

/**
 * Drive a game where every player is controlled by the bot logic. Each step,
 * every bot that wants to act gets one action; when no bot wants to act, the
 * clock jumps to the next timer.
 */
export function simulateBots(initial: GameState, maxSteps = 20_000): SimResult {
  let s = initial;
  let now = T0;
  let actions = 0;
  let ticks = 0;
  let botStalls = 0;
  for (let step = 0; step < maxSteps && s.phase === 'playing'; step++) {
    let acted = false;
    for (const p of s.players) {
      const action = botAction(s, p.id);
      if (!action) continue;
      const res = applyAction(s, p.id, action, now);
      if (!res.ok) throw new Error(`Bot ${p.id} chose invalid ${JSON.stringify(action)}: ${res.error} (round ${s.round}, stage ${s.turn.stage}, pending ${s.pending?.kind})`);
      s = res.state;
      checkInvariants(s);
      actions++;
      acted = true;
      now += 50;
      if (s.phase !== 'playing') break;
    }
    if (!acted) {
      const wake = nextWakeTime(s);
      if (wake === null) throw new Error(`Game stuck: no bot wants to act and no timer (round ${s.round}, stage ${s.turn.stage}, pending ${s.pending?.kind}, debts ${s.debts.length})`);
      now = Math.max(now, wake);
      if (s.deadline && s.deadline.at <= now && !(s.auction && s.auction.endsAt <= now)) {
        if (s.players.find((p) => p.id === s.deadline?.playerId)?.isBot) botStalls++;
      }
      const next = tick(s, now);
      if (next === s) throw new Error('tick() made no progress at its own wake time');
      s = next;
      checkInvariants(s);
      ticks++;
    }
  }
  return { state: s, actions, ticks, botStalls };
}
