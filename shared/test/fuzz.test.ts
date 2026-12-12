// Chaos test: random players fire random (often invalid) actions at the engine.
// Every accepted action must leave the game in a valid state, the engine must
// never throw, and timers must always keep the game moving to an end.

import { describe, expect, it } from 'vitest';
import {
  BOARD_SIZE,
  GameError,
  applyAction,
  applySystemAction,
  auctionFloor,
  createGame,
  isOwnable,
  leaseMinRent,
  nextWakeTime,
  tick,
  type Action,
  type GameState,
  type SystemAction,
} from '../src/index.js';
import { T0, checkInvariants, players } from './helpers.js';

class Fuzz {
  constructor(private seed: number) {}
  next(): number {
    let t = (this.seed = (this.seed + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }
  pick<T>(items: readonly T[]): T | undefined {
    return items.length ? items[this.int(0, items.length - 1)] : undefined;
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
}

function randomAction(s: GameState, playerId: string, f: Fuzz): Action {
  const me = s.players.find((p) => p.id === playerId);
  const others = s.players.filter((p) => p.id !== playerId).map((p) => p.id);
  const owned = s.tiles.map((t, i) => (t.owner === playerId ? i : -1)).filter((i) => i >= 0);
  const anyOwned = s.tiles.map((t, i) => (t.owner && t.owner !== playerId ? i : -1)).filter((i) => i >= 0);
  const tile = f.chance(0.8) && owned.length ? (f.pick(owned) as number) : f.int(-2, BOARD_SIZE + 1);
  const other = f.pick(others) ?? 'nobody';
  const cardId = f.pick(me?.cards ?? [])?.id ?? 'bogus';
  const pend = s.pending;

  // Bias towards answering whatever is waiting on this player.
  if (pend && pend.playerId === playerId && f.chance(0.6)) {
    switch (pend.kind) {
      case 'buy':
        return f.chance(0.5) ? { type: 'buy' } : { type: 'declineBuy' };
      case 'eventChoice':
        return { type: 'chooseEventOption', option: f.int(-1, 2) };
      case 'blackMarket':
        return f.chance(0.5) ? { type: 'blackMarketBuy', index: f.int(-1, 3) } : { type: 'blackMarketSkip' };
      case 'casino':
        return f.chance(0.5) ? { type: 'casinoBet', mode: f.pick(['safe', 'flip', 'longshot'] as const) ?? 'flip', amount: f.int(0, 400) } : { type: 'casinoSkip' };
      case 'stock':
        return f.pick<Action>([{ type: 'stockBuy', shares: f.int(-1, 20) }, { type: 'stockSell', shares: f.int(-1, 20) }, { type: 'stockDone' }]) as Action;
      case 'diceChoice':
        return { type: 'chooseDice', index: f.int(-1, 2) };
      case 'reaction':
        return { type: 'reactionRespond', use: f.chance(0.5) };
      case 'leaseBuyout':
        return { type: 'leaseBuyoutRespond', buy: f.chance(0.5) };
    }
  }
  const trade = s.trades.find((t) => t.toId === playerId);
  if (trade && f.chance(0.5)) return { type: 'respondTrade', tradeId: trade.id, accept: f.chance(0.5) };
  const lease = s.leases.find((l) => l.tenantId === playerId && l.status === 'offered');
  if (lease && f.chance(0.5)) return { type: 'respondLease', leaseId: lease.id, accept: f.chance(0.6) };
  if (s.auction && f.chance(0.5)) {
    const min = s.auction.highBidderId ? s.auction.highBid + 10 : s.auction.minBid;
    return { type: 'bid', amount: min + f.int(-5, 60) };
  }

  const options: (() => Action)[] = [
    () => ({ type: 'roll' }),
    () => ({ type: 'roll' }),
    () => ({ type: 'endTurn' }),
    () => ({ type: 'endTurn' }),
    () => ({ type: 'payJailFine' }),
    () => ({ type: 'build', tile }),
    () => ({ type: 'build', tile }),
    () => ({ type: 'demolish', tile }),
    () => ({ type: 'mortgage', tile }),
    () => ({ type: 'unmortgage', tile }),
    () => ({ type: 'sellToBank', tile }),
    () => ({ type: 'startAuction', tile, minPrice: isOwnable(tile) ? auctionFloor(s, tile) + f.int(-20, 100) : 50 }),
    () => ({
      type: 'proposeTrade',
      toId: other,
      offerCash: f.chance(0.5) ? f.int(0, 400) : 0,
      offerTiles: owned.filter(() => f.chance(0.3)),
      requestCash: f.chance(0.3) ? f.int(0, 300) : 0,
      requestTiles: anyOwned.filter(() => f.chance(0.2)),
    }),
    () => ({ type: 'cancelTrade', tradeId: f.pick(s.trades)?.id ?? 'x' }),
    () => ({
      type: 'proposeLease',
      toId: other,
      tile,
      rent: isOwnable(tile) ? leaseMinRent(tile) + f.int(-3, 40) : 10,
      rounds: f.int(2, 11),
      buyout: f.chance(0.5) ? f.int(0, 500) : null,
    }),
    () => ({ type: 'cancelLeaseOffer', leaseId: f.pick(s.leases)?.id ?? 'x' }),
    () => ({ type: 'terminateLease', leaseId: f.pick(s.leases)?.id ?? 'x' }),
    () => ({ type: 'playCard', cardId, target: { tile: f.int(0, BOARD_SIZE - 1), playerId: other } }),
    () => ({ type: 'playCard', cardId, target: { tile: f.pick(anyOwned) ?? tile, playerId: other } }),
    () => ({ type: 'ghostHaunt', tile: f.pick(anyOwned) ?? f.int(0, 39) }),
    () => ({ type: 'ghostNudge', playerId: other, dir: f.chance(0.5) ? 1 : -1 }),
    () => ({ type: 'ghostCurse', playerId: other }),
    () => ({ type: 'declareBankruptcy' }),
    () => ({ type: 'stockSell', shares: f.int(1, 5) }),
  ];
  return (f.pick(options) as () => Action)();
}

function runChaosGame(seed: number, nPlayers: number): { state: GameState; accepted: number } {
  const f = new Fuzz(seed * 7 + 3);
  let s = createGame({
    id: `fuzz${seed}`,
    players: players(nPlayers),
    settings: { maxRounds: f.pick([0, 8, 15]) ?? 8, turnTimer: 30, auctions: f.chance(0.8), startingCash: f.pick([500, 1500, 2500]) ?? 1500 },
    seed,
    now: T0,
  });
  let now = T0;
  let accepted = 0;
  for (let step = 0; step < 6000 && s.phase === 'playing'; step++) {
    now += f.int(10, 900);
    // Occasionally let a timer fire.
    const wake = nextWakeTime(s);
    if (wake !== null && (now >= wake || f.chance(0.08))) {
      now = Math.max(now, wake);
      s = tick(s, now);
      try {
        checkInvariants(s);
      } catch (err) {
        throw new Error(`After tick (seed ${seed}, step ${step}): ${err instanceof Error ? err.message : String(err)}`);
      }
      continue;
    }
    if (f.chance(0.01)) {
      const target = f.pick(s.players)?.id ?? 'p1';
      const sys: SystemAction = f.chance(0.15) ? { type: 'leave', playerId: target } : { type: 'setConnected', playerId: target, connected: f.chance(0.5) };
      const res = applySystemAction(s, sys, now);
      if (res.ok) {
        s = res.state;
        try {
          checkInvariants(s);
        } catch (err) {
          throw new Error(`After ${JSON.stringify(sys)} (seed ${seed}, step ${step}): ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      continue;
    }
    const actor = f.pick(s.players)?.id ?? 'p1';
    const action = randomAction(s, actor, f);
    let res;
    try {
      res = applyAction(s, actor, action, now);
    } catch (err) {
      throw new Error(`Engine threw on ${JSON.stringify(action)} by ${actor} (seed ${seed}, step ${step}): ${err instanceof Error ? err.stack : String(err)}`);
    }
    if (res.ok) {
      s = res.state;
      accepted++;
      try {
        checkInvariants(s);
      } catch (err) {
        throw new Error(`After ${JSON.stringify(action)} by ${actor} (seed ${seed}, step ${step}): ${err instanceof Error ? err.message : String(err)}`);
      }
    } else {
      expect(typeof res.error).toBe('string');
    }
  }
  // Drain with timers only (everyone AFK). A round-limited game must still
  // finish; an unlimited one (where AFK players never buy anything) must keep
  // moving, which we check for a few thousand timer steps.
  const drainSteps = s.settings.maxRounds > 0 ? 200_000 : 3_000;
  for (let i = 0; i < drainSteps && s.phase === 'playing'; i++) {
    for (const p of s.players) {
      if (p.connected) {
        const r = applySystemAction(s, { type: 'setConnected', playerId: p.id, connected: false }, now);
        if (r.ok) s = r.state;
      }
    }
    const wake = nextWakeTime(s);
    if (wake === null) throw new Error(`Seed ${seed}: game stuck with no timer (stage ${s.turn.stage}, pending ${s.pending?.kind}, debts ${s.debts.length})`);
    now = Math.max(now + 1, wake);
    const next = tick(s, now);
    s = next;
    checkInvariants(s);
  }
  return { state: s, accepted };
}

/** Let the test runner's worker process its messages between long synchronous games. */
const yieldToRunner = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('chaos', () => {
  // 400 games, split into chunks so no single test blocks the test runner for long.
  const CHUNK = 25;
  for (let chunk = 0; chunk < 16; chunk++) {
    const first = chunk * CHUNK + 1;
    it(`survives random actions in games ${first}-${first + CHUNK - 1} without breaking a rule`, async () => {
      let accepted = 0;
      for (let seed = first; seed < first + CHUNK; seed++) {
        await yieldToRunner();
        const r = runChaosGame(seed, 2 + (seed % 5));
        accepted += r.accepted;
        if (r.state.settings.maxRounds > 0) expect(r.state.phase, `seed ${seed}`).toBe('ended');
      }
      // Make sure the fuzzer actually exercises the engine rather than failing everything.
      expect(accepted).toBeGreaterThan(CHUNK * 40);
    });
  }

  it('rejects unknown action types and malformed input without throwing', () => {
    const s = createGame({ id: 'm', players: players(2), seed: 1, now: T0 });
    const bad: unknown[] = [
      { type: 'nope' },
      { type: 'bid', amount: 'lots' },
      { type: 'bid', amount: NaN },
      { type: 'build', tile: 1.5 },
      { type: 'build', tile: null },
      { type: 'proposeTrade', toId: 'p2', offerCash: 1, offerTiles: 'x', requestCash: 0, requestTiles: [] },
      { type: 'casinoBet', mode: 'hack', amount: 10 },
      { type: 'proposeLease', toId: 'p2', tile: 39, rent: Infinity, rounds: 3, buyout: null },
      { type: 'playCard', cardId: {}, target: 5 },
      { type: 'chooseEventOption', option: '0' },
    ];
    for (const action of bad) {
      let res;
      try {
        res = applyAction(s, s.order[0] as string, action as Action, T0);
      } catch (err) {
        if (err instanceof GameError) throw new Error('GameError escaped');
        throw new Error(`threw on ${JSON.stringify(action)}: ${String(err)}`);
      }
      expect(res.ok, JSON.stringify(action)).toBe(false);
    }
  });
});
