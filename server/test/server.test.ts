import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { botAction, type GameState } from '@brokedown/shared';
import type { GameServer } from '../src/server.js';
import { TestClient, sleep, startTestServer } from './helpers.js';

let server: GameServer;
const clients: TestClient[] = [];

async function client(): Promise<TestClient> {
  const c = await TestClient.connect(server);
  clients.push(c);
  return c;
}

beforeEach(async () => {
  server = await startTestServer();
});

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await server.close();
});

/** Play for a test client using the bot logic on its own (redacted) view, until `done`. */
async function drive(players: TestClient[], done: () => boolean, timeoutMs = 90_000): Promise<{ actions: number; rejected: number }> {
  const start = Date.now();
  let actions = 0;
  let rejected = 0;
  while (!done()) {
    if (Date.now() - start > timeoutMs) throw new Error('Game did not finish in time');
    let acted = false;
    for (const p of players) {
      const view = p.game?.view;
      if (!view || view.phase !== 'playing') continue;
      const action = botAction(view as unknown as GameState, p.me);
      if (!action) continue;
      const before = p.updates;
      const res = await p.call('game:action', { action });
      // Play at a human-ish pace so the server's flood protection is not triggered.
      await sleep(60);
      if (res.ok) {
        actions++;
        acted = true;
        // Wait for the resulting state before deciding again.
        await p.until(() => p.updates > before, 5_000, 'state after action');
      } else {
        rejected++;
      }
    }
    if (!acted) await sleep(15);
  }
  return { actions, rejected };
}

describe('rooms and lobby', () => {
  it('creates a room, lets friends join by code, and keeps everyone in sync', async () => {
    const host = await client();
    const friend = await client();
    const { code, token } = await host.create('  Prab  ');
    expect(code).toMatch(/^[A-HJ-KM-NP-Z2-9]{6}$/);
    expect(token.length).toBeGreaterThan(20);
    expect(host.room?.seats).toHaveLength(1);
    expect(host.room?.seats[0]).toMatchObject({ name: 'Prab', isHost: true, connected: true });

    await friend.enter(code.toLowerCase(), 'Prab');
    await host.until(() => host.room?.seats.length === 2);
    expect(host.room?.seats.map((s) => s.name)).toEqual(['Prab', 'Prab 2']);
    expect(new Set(host.room?.seats.map((s) => s.color)).size).toBe(2);
    expect(friend.room?.you).toBe(friend.me);
    expect(host.chat.map((m) => m.text)).toContain('Prab 2 joined.');
  });

  it('rejects bad codes and names', async () => {
    const c = await client();
    expect(await c.call('room:join', { code: 'ZZZZZZ', name: 'A' })).toEqual({ ok: false, error: 'No room with that code' });
    expect(await c.call('room:join', { code: 'abc', name: 'A' })).toEqual({ ok: false, error: 'That room code is not valid' });
    expect(await c.call('room:create', { name: '   ' })).toEqual({ ok: false, error: 'Pick a name' });
    expect(await c.call('room:create', { name: 42 })).toMatchObject({ ok: false });
    expect(await c.call('room:create', null)).toMatchObject({ ok: false });
    const { code } = await c.create('A​\u0007 very long name that goes on and on');
    expect(c.room?.seats[0]?.name).toBe('A very long name tha');
    expect(code).toHaveLength(6);
  });

  it('only lets the host change settings, manage bots and start', async () => {
    const host = await client();
    const friend = await client();
    const { code } = await host.create('Host');
    await friend.enter(code, 'Friend');

    expect(await friend.call('lobby:settings', { maxRounds: 30 })).toEqual({ ok: false, error: 'Only the host can do that' });
    expect(await friend.call('lobby:addBot', { level: 'easy' })).toEqual({ ok: false, error: 'Only the host can do that' });
    expect(await friend.call('lobby:start')).toEqual({ ok: false, error: 'Only the host can do that' });

    expect(await host.call('lobby:settings', { maxRounds: 25 })).toEqual({ ok: false, error: 'Invalid round limit' });
    expect(await host.call('lobby:settings', { maxRounds: 30, hacked: true })).toMatchObject({ ok: false });
    await host.ok('lobby:settings', { maxRounds: 30, startingCash: 2000, turnTimer: 60, auctions: false });
    await friend.until(() => friend.room?.settings.maxRounds === 30);
    expect(friend.room?.settings).toEqual({ maxRounds: 30, startingCash: 2000, turnTimer: 60, auctions: false });

    await host.ok('lobby:addBot', { level: 'normal' });
    await host.until(() => host.room?.seats.length === 3);
    const bot = host.room?.seats.find((s) => s.isBot);
    expect(bot).toMatchObject({ botLevel: 'normal', connected: true });
    await host.ok('lobby:removeSeat', { playerId: bot?.id });
    await host.until(() => host.room?.seats.length === 2);

    expect(await host.call('lobby:addBot', { level: 'insane' })).toMatchObject({ ok: false });
  });

  it('lets players pick unique colors and names', async () => {
    const host = await client();
    const friend = await client();
    const { code } = await host.create('Host');
    await friend.enter(code, 'Friend');
    const hostColor = host.room?.seats[0]?.color;
    expect(await friend.call('lobby:profile', { color: hostColor })).toEqual({ ok: false, error: 'That color is taken' });
    expect(await friend.call('lobby:profile', { color: '#123456' })).toEqual({ ok: false, error: 'Pick one of the available colors' });
    await friend.ok('lobby:profile', { name: 'Host', color: '#ec4899' });
    await host.until(() => host.room?.seats[1]?.color === '#ec4899');
    expect(host.room?.seats[1]?.name).toBe('Host 2');
  });

  it('caps a room at 6 players', async () => {
    const host = await client();
    const { code } = await host.create('Host');
    for (let i = 0; i < 5; i++) await host.ok('lobby:addBot', { level: 'easy' });
    const late = await client();
    expect(await late.call('room:join', { code, name: 'Late' })).toEqual({ ok: false, error: 'This room is full' });
    expect(await host.call('lobby:addBot', { level: 'easy' })).toEqual({ ok: false, error: 'This room is full' });
  });

  it('passes the host role on when the host leaves, and deletes empty rooms', async () => {
    const host = await client();
    const friend = await client();
    const { code } = await host.create('Host');
    await friend.enter(code, 'Friend');
    await host.ok('room:leave');
    await friend.until(() => friend.room?.hostId === friend.me);
    expect(friend.room?.seats).toHaveLength(1);
    expect(server.rooms.has(code)).toBe(true);
    await friend.ok('room:leave');
    expect(server.rooms.has(code)).toBe(false);
  });

  it('frees a disconnected lobby seat after the grace period', async () => {
    const host = await client();
    const friend = await client();
    const { code } = await host.create('Host');
    await friend.enter(code, 'Friend');
    friend.close();
    await host.until(() => host.room?.seats[1]?.connected === false);
    expect(await host.call('lobby:start')).toEqual({ ok: false, error: 'Waiting for Friend to reconnect' });
    await host.until(() => host.room?.seats.length === 1, 5_000, 'seat to be freed');
  });
});

describe('playing', () => {
  it('starts a game, hides private information, and only accepts moves from the right player', async () => {
    const host = await client();
    const friend = await client();
    const { code } = await host.create('Host');
    expect(await host.call('lobby:start')).toEqual({ ok: false, error: 'You need at least 2 players' });
    await friend.enter(code, 'Friend');
    await host.ok('lobby:start');
    await host.until(() => host.game !== null && friend.game !== null);
    expect(host.room?.phase).toBe('playing');

    const hv = host.game!.view;
    const fv = friend.game!.view;
    expect(hv.you).toBe(host.me);
    expect(hv.players.find((p) => p.id === host.me)?.cards).toHaveLength(1);
    expect(hv.players.find((p) => p.id === friend.me)?.cards).toHaveLength(0);
    expect(hv.players.find((p) => p.id === friend.me)?.cardCount).toBe(1);
    expect(JSON.stringify(hv)).not.toContain('"rng"');
    expect(JSON.stringify(fv)).not.toContain('"eventDeck"');
    expect(typeof host.game!.serverNow).toBe('number');

    const late = await client();
    expect(await late.call('room:join', { code, name: 'Late' })).toEqual({ ok: false, error: 'This game has already started' });

    const current = hv.turn.playerId === host.me ? host : friend;
    const other = current === host ? friend : host;
    expect(await other.call('game:action', { action: { type: 'roll' } })).toEqual({ ok: false, error: "It's not your turn" });
    expect(await other.call('game:action', { action: { type: 'nonsense' } })).toMatchObject({ ok: false });
    expect(await other.call('game:action', { action: 'roll' })).toMatchObject({ ok: false });
    const before = current.updates;
    await current.ok('game:action', { action: { type: 'roll' } });
    await current.until(() => current.updates > before);
    expect(current.game!.view.turn.lastDice).not.toBeNull();
  });

  it('plays a complete game with humans and bots, then goes back to the lobby for a rematch', async () => {
    const host = await client();
    const friend = await client();
    const { code } = await host.create('Host');
    await friend.enter(code, 'Friend');
    await host.ok('lobby:addBot', { level: 'normal' });
    await host.ok('lobby:addBot', { level: 'easy' });
    await host.ok('lobby:settings', { maxRounds: 15 });
    await host.ok('lobby:start');
    await host.until(() => host.game !== null && friend.game !== null);

    const { actions } = await drive([host, friend], () => host.room?.phase === 'ended');
    expect(actions).toBeGreaterThan(20);
    await friend.until(() => friend.game?.view.phase === 'ended');
    const view = host.game!.view;
    expect(view.standings).toHaveLength(4);
    expect(view.winnerId).not.toBeNull();
    // Once the game is over, everyone's cards are revealed.
    expect(view.players.every((p) => p.cards.length === p.cardCount)).toBe(true);

    expect(await friend.call('room:rematch')).toEqual({ ok: false, error: 'Only the host can do that' });
    await host.ok('room:rematch');
    await friend.until(() => friend.room?.phase === 'lobby');
    expect(friend.room?.seats).toHaveLength(4);
    expect(server.rooms.get(code)?.game).toBeNull();
  });

  it('runs an all-bot game to the end with the host watching', async () => {
    const host = await client();
    await host.create('Host');
    for (let i = 0; i < 3; i++) await host.ok('lobby:addBot', { level: i % 2 ? 'easy' : 'normal' });
    await host.ok('lobby:settings', { maxRounds: 15, turnTimer: 30 });
    await host.ok('lobby:start');
    // The host never acts: their turn timer auto-plays for them.
    await host.until(() => host.room?.phase === 'ended', 90_000, 'game end');
    expect(host.game?.view.standings).toHaveLength(4);
  });
});

describe('connections', () => {
  it('rejoins the same seat with the token after a disconnect, and auto-plays while away', async () => {
    const host = await client();
    const friend = await client();
    const { code } = await host.create('Host');
    const join = await friend.enter(code, 'Friend');
    await host.ok('lobby:start');
    await host.until(() => host.game !== null);

    friend.close();
    await host.until(() => host.room?.seats.find((s) => s.id === join.playerId)?.connected === false);
    await host.until(() => host.game?.view.players.find((p) => p.id === join.playerId)?.connected === false);

    const back = await client();
    const res = await back.ok<{ playerId: string }>('room:rejoin', { code, token: join.token });
    expect(res.playerId).toBe(join.playerId);
    await back.until(() => back.game !== null && back.room !== null);
    expect(back.game?.view.you).toBe(join.playerId);
    await host.until(() => host.game?.view.players.find((p) => p.id === join.playerId)?.connected === true);
  });

  it('moves the seat to the newest tab and disconnects the old one', async () => {
    const host = await client();
    const { code, token } = await host.create('Host');
    const tab2 = await client();
    await tab2.ok('room:rejoin', { code, token });
    await host.until(() => host.removed === 'replaced');
    expect(await host.call('lobby:addBot', { level: 'easy' })).toEqual({ ok: false, error: 'You are not in a room' });
    await tab2.ok('lobby:addBot', { level: 'easy' });
  });

  it('rejects unknown tokens and kicked players', async () => {
    const host = await client();
    const friend = await client();
    const { code } = await host.create('Host');
    const join = await friend.enter(code, 'Friend');
    expect(await host.call('room:rejoin', { code, token: 'x'.repeat(32) })).toEqual({ ok: false, error: 'Your seat in that room is gone' });
    await host.ok('lobby:removeSeat', { playerId: join.playerId });
    await friend.until(() => friend.removed === 'kicked');
    const again = await client();
    expect(await again.call('room:rejoin', { code, token: join.token })).toEqual({ ok: false, error: 'Your seat in that room is gone' });
  });

  it('forfeits a player who leaves mid-game', async () => {
    const host = await client();
    const a = await client();
    const b = await client();
    const { code } = await host.create('Host');
    await a.enter(code, 'A');
    const bj = await b.enter(code, 'B');
    await host.ok('lobby:start');
    await host.until(() => host.game !== null);
    await b.ok('room:leave');
    await host.until(() => host.game?.view.players.find((p) => p.id === bj.playerId)?.status === 'left');
    expect(server.rooms.get(code)?.findByToken(bj.token)).toBeUndefined();
  });
});

describe('vote-kick', () => {
  /** Host plus named friends in a started game. */
  async function startedGame(names: string[], bots = 0): Promise<{ code: string; host: TestClient; others: TestClient[]; ids: string[] }> {
    const host = await client();
    const { code } = await host.create('Host');
    const others: TestClient[] = [];
    for (const n of names) {
      const c = await client();
      await c.enter(code, n);
      others.push(c);
    }
    for (let i = 0; i < bots; i++) await host.ok('lobby:addBot', { level: 'easy' });
    await host.ok('lobby:start');
    await host.until(() => host.game !== null);
    return { code, host, others, ids: others.map((o) => o.me) };
  }

  it('removes a player once a majority of the others vote, and voids their rejoin link', async () => {
    const { code, host, others, ids } = await startedGame(['A', 'B', 'C']);
    const [a, , c] = others as [TestClient, TestClient, TestClient];
    const cId = ids[2]!;
    await host.ok('game:voteKick', { playerId: cId });
    await host.until(() => host.room?.kickVote?.targetId === cId);
    // Three voters (Host, A, B): two votes needed.
    expect(host.room?.kickVote).toMatchObject({ votes: [host.me], needed: 2 });
    expect(await c.call('game:voteKick', { playerId: cId })).toEqual({ ok: false, error: 'You cannot vote right now' });
    expect(await host.call('game:voteKick', { playerId: cId })).toEqual({ ok: false, error: 'You already voted' });
    await a.ok('game:voteKick', { playerId: cId });
    await c.until(() => c.removed === 'votedOut');
    await host.until(() => host.game?.view.players.find((p) => p.id === cId)?.status === 'left');
    expect(host.room?.kickVote).toBeNull();
    expect(server.rooms.get(code)?.findByToken(c.join!.token)).toBeUndefined();
  });

  it('needs two votes for a connected player, but one is enough once they drop out', async () => {
    const { host, others, ids } = await startedGame(['Friend'], 1);
    const friendId = ids[0]!;
    expect(await host.call('game:voteKick', { playerId: friendId })).toEqual({ ok: false, error: 'Not enough players online to kick Friend while they are connected' });
    others[0]!.close();
    await host.until(() => host.room?.seats.find((s) => s.id === friendId)?.connected === false);
    await host.ok('game:voteKick', { playerId: friendId });
    await host.until(() => host.game?.view.players.find((p) => p.id === friendId)?.status === 'left');
  });

  it('expires an unfinished vote and blocks a new one against that player for a while', async () => {
    const { host, ids } = await startedGame(['A', 'B']);
    const bId = ids[1]!;
    await host.ok('game:voteKick', { playerId: bId });
    await host.until(() => host.room?.kickVote !== null);
    // 60 game seconds at test speed.
    await host.until(() => host.room?.kickVote === null, 10_000, 'vote to expire');
    expect(host.chat.some((m) => m.text === 'The vote to kick B failed.')).toBe(true);
    const again = await host.call('game:voteKick', { playerId: bId });
    expect(again.ok).toBe(false);
    expect(!again.ok && again.error).toMatch(/just failed/);
  });

  it('allows one vote at a time, never against bots, and only during a game', async () => {
    const lobbyHost = await client();
    await lobbyHost.create('Solo');
    expect(await lobbyHost.call('game:voteKick', { playerId: 'x' })).toEqual({ ok: false, error: 'You can only vote to kick during a game' });

    const { host, ids } = await startedGame(['A', 'B', 'C'], 1);
    const bot = host.room?.seats.find((s) => s.isBot);
    expect(await host.call('game:voteKick', { playerId: bot!.id })).toEqual({ ok: false, error: 'Only human players can be kicked' });
    await host.ok('game:voteKick', { playerId: ids[1] });
    expect(await host.call('game:voteKick', { playerId: ids[2] })).toEqual({ ok: false, error: 'Another kick vote is already running' });
  });
});

describe('chat and abuse protection', () => {
  it('broadcasts cleaned chat messages to the room', async () => {
    const host = await client();
    const friend = await client();
    const { code } = await host.create('Host');
    await friend.enter(code, 'Friend');
    await friend.ok('chat:send', { text: '  gg   <b>wp</b>‮ ' });
    await host.until(() => host.chat.some((m) => m.playerId === friend.me));
    const msg = host.chat.find((m) => m.playerId === friend.me);
    expect(msg).toMatchObject({ name: 'Friend', text: 'gg <b>wp</b>' });
    expect(await friend.call('chat:send', { text: '   ' })).toEqual({ ok: false, error: 'Message is empty' });
    const long = await friend.call('chat:send', { text: 'x'.repeat(500) });
    expect(long.ok).toBe(true);
    await host.until(() => host.chat.some((m) => m.text.length === 200));
  });

  it('rate-limits chat spam and request floods', async () => {
    const host = await client();
    await host.create('Host');
    const results = await Promise.all(Array.from({ length: 12 }, (_, i) => host.call('chat:send', { text: `spam ${i}` })));
    expect(results.filter((r) => !r.ok).length).toBeGreaterThan(0);
    expect(results.find((r) => !r.ok)).toEqual({ ok: false, error: 'Slow down a little' });

    const flood = await Promise.all(Array.from({ length: 120 }, () => host.call('lobby:settings', { auctions: true })));
    expect(flood.filter((r) => !r.ok).length).toBeGreaterThan(50);
  });

  it('limits how fast one address can create rooms', async () => {
    const results = [];
    for (let i = 0; i < 12; i++) {
      const c = await client();
      results.push(await c.call('room:create', { name: `P${i}` }));
    }
    expect(results.filter((r) => r.ok)).toHaveLength(10);
    expect(results.at(-1)).toEqual({ ok: false, error: 'You are creating rooms too fast. Wait a minute' });
  });

  it('survives events without acknowledgement callbacks and junk payloads', async () => {
    const host = await client();
    await host.create('Host');
    const raw = host.socket as unknown as { emit: (...a: unknown[]) => void };
    raw.emit('lobby:start');
    raw.emit('game:action', { action: { type: 'roll' } });
    raw.emit('room:join', 'garbage');
    raw.emit('unknown:event', { x: 1 });
    raw.emit('chat:send', { text: { nested: true } }, () => undefined);
    await sleep(100);
    expect(host.socket.connected).toBe(true);
    const res = await fetch(`${server.url}/healthz`);
    expect(await res.json()).toMatchObject({ ok: true, rooms: 1 });
  });
});
