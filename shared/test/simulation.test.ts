import { describe, expect, it } from 'vitest';
import { createGame } from '../src/index.js';
import { T0, players, simulateBots } from './helpers.js';

/** Let the test runner's worker process its messages between long synchronous games. */
const yieldToRunner = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('full bot games', () => {
  it('plays 150 complete 4-player games to the round limit without breaking a rule', async () => {
    let endedByRounds = 0;
    let endedLastStanding = 0;
    let bankruptcies = 0;
    for (let seed = 1; seed <= 150; seed++) {
      await yieldToRunner();
      const s = createGame({ id: `sim${seed}`, players: players(4, { bots: true }), settings: { maxRounds: 20 }, seed, now: T0 });
      const { state, botStalls } = simulateBots(s);
      expect(state.phase, `seed ${seed} finished`).toBe('ended');
      expect(botStalls, `seed ${seed}: bots never stall`).toBe(0);
      if (state.endReason === 'rounds') endedByRounds++;
      else endedLastStanding++;
      bankruptcies += state.bankruptCount;
    }
    expect(endedByRounds + endedLastStanding).toBe(150);
    // Sanity: the economy should produce at least some bankruptcies across 150 games.
    expect(bankruptcies).toBeGreaterThan(0);
  });

  it('plays unlimited-round games until one player is left', async () => {
    for (let seed = 500; seed < 530; seed++) {
      await yieldToRunner();
      const s = createGame({ id: `u${seed}`, players: players(3, { bots: true }), settings: { maxRounds: 0 }, seed, now: T0 });
      const { state, botStalls } = simulateBots(s, 200_000);
      expect(state.phase, `seed ${seed} finished`).toBe('ended');
      expect(state.endReason).toBe('lastStanding');
      expect(botStalls).toBe(0);
    }
  });

  it('works for every player count from 2 to 6', async () => {
    for (let n = 2; n <= 6; n++) {
      for (let seed = 1; seed <= 10; seed++) {
        await yieldToRunner();
        const s = createGame({ id: `n${n}-${seed}`, players: players(n, { bots: true }), settings: { maxRounds: 15 }, seed: seed * 97 + n, now: T0 });
        const { state } = simulateBots(s);
        expect(state.phase).toBe('ended');
        expect(state.standings?.length).toBe(n);
      }
    }
  });

  it('is deterministic for a given seed', () => {
    const run = () => simulateBots(createGame({ id: 'd', players: players(4, { bots: true }), settings: { maxRounds: 10 }, seed: 7, now: T0 })).state;
    const a = run();
    const b = run();
    expect(a.standings).toEqual(b.standings);
    expect(a.log.map((l) => l.text)).toEqual(b.log.map((l) => l.text));
  });
});
