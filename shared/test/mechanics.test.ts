import { describe, expect, it } from 'vitest';
import {
  AFK_EXTENSION_MS,
  AFK_GRACE_MS,
  AFK_MAX_EXTENSIONS,
  AUCTION_DURATION_MS,
  DISCONNECTED_TIMEOUT_MS,
  EVENTS,
  REACTION_TIMEOUT_MS,
  applyAction,
  applySystemAction,
  calcRent,
  isFinalRounds,
  tick,
  tileDef,
  viewFor,
  createGame,
  type Action,
  type CardType,
  type GameState,
} from '../src/index.js';
import { T0, act, actFail, checkInvariants, forceDice, give, player, players, setupGame } from './helpers.js';

function connect(s: GameState, playerId: string, connected = true): GameState {
  const r = applySystemAction(s, { type: 'setConnected', playerId, connected }, T0);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

const NEPAL = 1;
const INDIA = 3;
const ETHIOPIA = 26;
const TANZANIA = 27;
const KENYA = 29;
const SOUTH_KOREA = 11;
const USA = 39;

function card(s: GameState, playerId: string, type: CardType, id = `c-${type}`): string {
  player(s, playerId).cards.push({ id, type });
  return id;
}

// ---------------------------------------------------------------------------

describe('auctioning your own property', () => {
  it('requires a minimum price of at least the original price', () => {
    let s = setupGame(3);
    give(s, 'p1', [ETHIOPIA]);
    expect(actFail(s, 'p1', { type: 'startAuction', tile: ETHIOPIA, minPrice: 90 })).toMatch(/at least \$100/);
    s = act(s, 'p1', { type: 'startAuction', tile: ETHIOPIA, minPrice: 100 });
    expect(s.auction).toMatchObject({ tile: ETHIOPIA, sellerId: 'p1', minBid: 100 });
    expect(actFail(s, 'p1', { type: 'bid', amount: 150 }, T0 + 100)).toMatch(/own auction/);
    expect(actFail(s, 'p2', { type: 'bid', amount: 99 }, T0 + 100)).toMatch(/at least \$100/);
    s = act(s, 'p2', { type: 'bid', amount: 120 }, T0 + 100);
    s = act(s, 'p3', { type: 'bid', amount: 200 }, T0 + 200);
    s = tick(s, T0 + AUCTION_DURATION_MS);
    expect(s.tiles[ETHIOPIA]?.owner).toBe('p3');
    expect(player(s, 'p1').cash).toBe(1700);
    expect(player(s, 'p3').cash).toBe(1300);
  });

  it('lowers the floor by the mortgage, which the buyer takes over', () => {
    let s = setupGame(2);
    give(s, 'p1', [ETHIOPIA]);
    s.tiles[ETHIOPIA]!.mortgaged = true;
    expect(actFail(s, 'p1', { type: 'startAuction', tile: ETHIOPIA, minPrice: 49 })).toMatch(/at least \$50/);
    s = act(s, 'p1', { type: 'startAuction', tile: ETHIOPIA, minPrice: 50 });
    s = act(s, 'p2', { type: 'bid', amount: 50 }, T0 + 10);
    s = tick(s, T0 + AUCTION_DURATION_MS);
    expect(s.tiles[ETHIOPIA]).toMatchObject({ owner: 'p2', mortgaged: true });
  });

  it('allows one auction per turn and none with buildings in the region', () => {
    let s = setupGame(2);
    give(s, 'p1', [ETHIOPIA, TANZANIA, KENYA, NEPAL]);
    s.tiles[KENYA]!.level = 1;
    expect(actFail(s, 'p1', { type: 'startAuction', tile: ETHIOPIA, minPrice: 100 })).toMatch(/Demolish/);
    s = act(s, 'p1', { type: 'startAuction', tile: NEPAL, minPrice: 60 });
    s = tick(s, T0 + AUCTION_DURATION_MS);
    expect(s.tiles[NEPAL]?.owner).toBe('p1');
    s.tiles[KENYA]!.level = 0;
    expect(actFail(s, 'p1', { type: 'startAuction', tile: ETHIOPIA, minPrice: 100 }, T0 + 20_000)).toMatch(/one auction per turn/);
  });

  it('lets a player in debt auction property to pay it off', () => {
    let s = setupGame(3);
    give(s, 'p2', [ETHIOPIA]);
    player(s, 'p2').cash = 0;
    s.debts.push({ id: 'd1', debtorId: 'p2', creditor: 'p1', amount: 120, reason: 'test' });
    s = act(s, 'p2', { type: 'startAuction', tile: ETHIOPIA, minPrice: 100 });
    expect(actFail(s, 'p2', { type: 'bid', amount: 100 }, T0 + 1)).toMatch(/own auction/);
    s = act(s, 'p3', { type: 'bid', amount: 140 }, T0 + 1);
    s = tick(s, T0 + AUCTION_DURATION_MS);
    expect(s.debts).toHaveLength(0);
    expect(player(s, 'p2').cash).toBe(20);
    expect(player(s, 'p1').cash).toBe(1620);
  });
});

describe('trading', () => {
  it('swaps property and cash when accepted', () => {
    let s = setupGame(2);
    give(s, 'p1', [ETHIOPIA]);
    give(s, 'p2', [NEPAL]);
    s = act(s, 'p1', { type: 'proposeTrade', toId: 'p2', offerCash: 50, offerTiles: [ETHIOPIA], requestCash: 0, requestTiles: [NEPAL] });
    const trade = s.trades[0];
    expect(trade).toBeDefined();
    expect(actFail(s, 'p1', { type: 'respondTrade', tradeId: trade!.id, accept: true })).toMatch(/not for you/);
    s = act(s, 'p2', { type: 'respondTrade', tradeId: trade!.id, accept: true });
    expect(s.tiles[ETHIOPIA]?.owner).toBe('p2');
    expect(s.tiles[NEPAL]?.owner).toBe('p1');
    expect(player(s, 'p1').cash).toBe(1450);
    expect(player(s, 'p2').cash).toBe(1550);
    expect(s.trades).toHaveLength(0);
  });

  it('validates what is being traded', () => {
    const s = setupGame(2);
    give(s, 'p1', [ETHIOPIA, TANZANIA, KENYA]);
    s.tiles[ETHIOPIA]!.level = 1;
    const base = { type: 'proposeTrade' as const, toId: 'p2', offerCash: 0, requestCash: 0, requestTiles: [] as number[] };
    expect(actFail(s, 'p1', { ...base, offerTiles: [TANZANIA] })).toMatch(/Demolish/);
    expect(actFail(s, 'p1', { ...base, offerTiles: [NEPAL] })).toMatch(/do not own/);
    expect(actFail(s, 'p1', { ...base, offerTiles: [] })).toMatch(/empty/);
    expect(actFail(s, 'p1', { ...base, offerTiles: [], offerCash: 5000 })).toMatch(/enough cash/);
    expect(actFail(s, 'p1', { ...base, toId: 'p1', offerTiles: [], offerCash: 5 })).toMatch(/yourself/);
    expect(actFail(s, 'p1', { ...base, offerTiles: [], offerCash: -5 })).toMatch(/non-negative/);
  });

  it('re-checks cash when the trade is accepted, and supports decline and cancel', () => {
    let s = setupGame(2);
    give(s, 'p2', [NEPAL]);
    s = act(s, 'p1', { type: 'proposeTrade', toId: 'p2', offerCash: 1000, offerTiles: [], requestCash: 0, requestTiles: [NEPAL] });
    player(s, 'p1').cash = 10;
    expect(actFail(s, 'p2', { type: 'respondTrade', tradeId: s.trades[0]!.id, accept: true })).toMatch(/enough cash/);
    const declined = act(s, 'p2', { type: 'respondTrade', tradeId: s.trades[0]!.id, accept: false });
    expect(declined.trades).toHaveLength(0);
    const cancelled = act(s, 'p1', { type: 'cancelTrade', tradeId: s.trades[0]!.id });
    expect(cancelled.trades).toHaveLength(0);
  });

  it('drops offers that can no longer happen', () => {
    let s = setupGame(3);
    give(s, 'p2', [NEPAL]);
    s = act(s, 'p1', { type: 'proposeTrade', toId: 'p2', offerCash: 100, offerTiles: [], requestCash: 0, requestTiles: [NEPAL] });
    s = act(s, 'p3', { type: 'proposeTrade', toId: 'p2', offerCash: 120, offerTiles: [], requestCash: 0, requestTiles: [NEPAL] });
    s = act(s, 'p2', { type: 'respondTrade', tradeId: s.trades[1]!.id, accept: true });
    expect(s.tiles[NEPAL]?.owner).toBe('p3');
    expect(s.trades).toHaveLength(0);
  });

  it('limits open offers per player', () => {
    let s = setupGame(2);
    for (let i = 0; i < 3; i++) s = act(s, 'p1', { type: 'proposeTrade', toId: 'p2', offerCash: 10 + i, offerTiles: [], requestCash: 0, requestTiles: [] });
    expect(actFail(s, 'p1', { type: 'proposeTrade', toId: 'p2', offerCash: 99, offerTiles: [], requestCash: 0, requestTiles: [] })).toMatch(/at most 3/);
  });
});

describe('leasing', () => {
  const lease = (overrides: Partial<Extract<Action, { type: 'proposeLease' }>> = {}): Action => ({
    type: 'proposeLease',
    toId: 'p2',
    tile: USA,
    rent: 40,
    rounds: 3,
    buyout: null,
    ...overrides,
  });

  it('enforces the lease rules', () => {
    const s = setupGame(2);
    give(s, 'p1', [USA]);
    expect(actFail(s, 'p1', lease({ rent: 39 }))).toMatch(/at least \$40/);
    expect(actFail(s, 'p1', lease({ rounds: 2 }))).toMatch(/3 to 10/);
    expect(actFail(s, 'p1', lease({ rounds: 11 }))).toMatch(/3 to 10/);
    expect(actFail(s, 'p1', lease({ toId: 'p1' }))).toMatch(/yourself/);
    expect(actFail(s, 'p1', lease({ tile: NEPAL }))).toMatch(/do not own/);
    // Payments + buyout must cover the price ($400): 40 x 3 + 279 = 399.
    expect(actFail(s, 'p1', lease({ buyout: 279 }))).toMatch(/at least the property price/);
    expect(applyAction(s, 'p1', lease({ buyout: 280 }), T0).ok).toBe(true);
    s.tiles[USA]!.mortgaged = true;
    expect(actFail(s, 'p1', lease())).toMatch(/mortgaged/);
  });

  it('pays the rent from landings to the tenant, and the fixed lease to the owner each round', () => {
    let s = setupGame(3);
    give(s, 'p1', [USA]);
    s = act(s, 'p1', lease({ rent: 40, rounds: 3 }));
    const id = s.leases[0]!.id;
    expect(actFail(s, 'p3', { type: 'respondLease', leaseId: id, accept: true })).toMatch(/not for you/);
    s = act(s, 'p2', { type: 'respondLease', leaseId: id, accept: true });
    expect(s.tiles[USA]?.leaseId).toBe(id);

    // The owner now pays the tenant when landing on their own leased property.
    player(s, 'p1').position = 36;
    forceDice(s, 1, 2);
    s = act(s, 'p1', { type: 'roll' });
    const rent = calcRent(s, USA, 3);
    expect(player(s, 'p1').cash).toBe(1500 - rent);
    expect(player(s, 'p2').cash).toBe(1500 + rent);

    // p2's turn starts: they pay the lease to p1.
    s = act(s, 'p1', { type: 'endTurn' });
    expect(s.turn.playerId).toBe('p2');
    expect(player(s, 'p2').cash).toBe(1500 + rent - 40);
    expect(player(s, 'p1').cash).toBe(1500 - rent + 40);
    expect(s.leases[0]?.paymentsMade).toBe(1);
  });

  it('blocks selling, mortgaging and building on a leased property', () => {
    const s = setupGame(2);
    give(s, 'p1', [NEPAL, INDIA]);
    s.leases.push({ id: 'l1', tile: NEPAL, ownerId: 'p1', tenantId: 'p2', rent: 6, rounds: 3, buyout: null, status: 'active', paymentsMade: 0, createdAt: T0 });
    s.tiles[NEPAL]!.leaseId = 'l1';
    expect(actFail(s, 'p1', { type: 'sellToBank', tile: NEPAL })).toMatch(/leased/);
    expect(actFail(s, 'p1', { type: 'mortgage', tile: NEPAL })).toMatch(/leased/);
    expect(actFail(s, 'p1', { type: 'build', tile: NEPAL })).toMatch(/leased/);
    expect(actFail(s, 'p1', { type: 'startAuction', tile: NEPAL, minPrice: 60 })).toMatch(/leased/);
    expect(actFail(s, 'p1', { type: 'proposeTrade', toId: 'p2', offerCash: 0, offerTiles: [NEPAL], requestCash: 0, requestTiles: [] })).toMatch(/leased/);
  });

  // A buy option can move a country out of its region, so the region must have no
  // buildings while one exists. Found by the fuzz test: a tenant bought Nepal while the
  // owner had built on India, leaving India with a house outside a full region.
  describe('buy options and buildings', () => {
    const optionLease = (status: 'offered' | 'active', buyout: number | null) => ({
      id: 'l1', tile: NEPAL, ownerId: 'p1', tenantId: 'p2', rent: 6, rounds: 10, buyout, status, paymentsMade: 0, createdAt: T0,
    });

    it('blocks building in the region while a country in it is leased with a buy option', () => {
      const s = setupGame(2);
      give(s, 'p1', [NEPAL, INDIA]);
      s.leases.push(optionLease('active', 100));
      s.tiles[NEPAL]!.leaseId = 'l1';
      expect(actFail(s, 'p1', { type: 'build', tile: INDIA })).toMatch(/Pokhara is leased with a buy option/);
    });

    it('still allows building elsewhere in the region when the lease has no buy option', () => {
      let s = setupGame(2);
      give(s, 'p1', [NEPAL, INDIA]);
      s.leases.push(optionLease('active', null));
      s.tiles[NEPAL]!.leaseId = 'l1';
      s = act(s, 'p1', { type: 'build', tile: INDIA });
      expect(s.tiles[INDIA]?.level).toBe(1);
    });

    it('blocks building while the owner has a buy-option offer out on the region', () => {
      const s = setupGame(2);
      give(s, 'p1', [NEPAL, INDIA]);
      s.leases.push(optionLease('offered', 100));
      expect(actFail(s, 'p1', { type: 'build', tile: INDIA })).toMatch(/Cancel it to build/);
    });

    it('refuses to offer a buy option while the region has buildings', () => {
      const s = setupGame(2);
      give(s, 'p1', [NEPAL, INDIA]);
      s.tiles[INDIA]!.level = 1;
      expect(actFail(s, 'p1', lease({ tile: NEPAL, rent: 6, rounds: 10, buyout: 100 }))).toMatch(/Demolish the buildings in this country/);
      // The same lease without a buy option is fine.
      expect(applyAction(s, 'p1', lease({ tile: NEPAL, rent: 6, rounds: 10, buyout: null }), T0).ok).toBe(true);
    });

    it('refuses to accept a buy-option offer if buildings appeared in the region meanwhile', () => {
      const s = setupGame(2);
      give(s, 'p1', [NEPAL, INDIA]);
      s.leases.push(optionLease('offered', 100));
      s.tiles[INDIA]!.level = 1;
      expect(actFail(s, 'p2', { type: 'respondLease', leaseId: 'l1', accept: true })).toMatch(/no longer valid/);
    });

    it('lets the tenant buy without leaving buildings outside a full region', () => {
      let s = setupGame(2);
      give(s, 'p1', [NEPAL, INDIA]);
      s.leases.push({ ...optionLease('active', 100), status: 'buyoutPending' as const, paymentsMade: 10 });
      s.tiles[NEPAL]!.leaseId = 'l1';
      s.pending = { id: 'p-test', kind: 'leaseBuyout', playerId: 'p2', leaseId: 'l1' };
      s = act(s, 'p2', { type: 'leaseBuyoutRespond', buy: true });
      expect(s.tiles[NEPAL]?.owner).toBe('p2');
      expect(s.tiles[INDIA]?.level).toBe(0);
      checkInvariants(s);
    });
  });

  function activeLease(s: GameState, buyout: number | null, paymentsMade: number) {
    give(s, 'p1', [USA]);
    s.leases.push({ id: 'l1', tile: USA, ownerId: 'p1', tenantId: 'p2', rent: 50, rounds: 4, buyout, status: 'active', paymentsMade, createdAt: T0 });
    s.tiles[USA]!.leaseId = 'l1';
  }

  it('returns the property to the owner after the last payment when there is no buy option', () => {
    let s = setupGame(2);
    activeLease(s, null, 3);
    forceDice(s, 1, 2);
    s = act(s, 'p1', { type: 'roll' });
    if (s.pending?.kind === 'buy') s = act(s, 'p1', { type: 'declineBuy' });
    if (s.auction) s = tick(s, s.auction.endsAt);
    s = act(s, 'p1', { type: 'endTurn' }, T0 + 60_000);
    expect(s.leases).toHaveLength(0);
    expect(s.tiles[USA]).toMatchObject({ owner: 'p1', leaseId: null });
    expect(player(s, 'p2').cash).toBe(1450);
  });

  it('asks the tenant to buy at the end, and transfers the property if they do', () => {
    let s = setupGame(2);
    activeLease(s, 300, 3);
    forceDice(s, 1, 2);
    s = act(s, 'p1', { type: 'roll' });
    if (s.pending?.kind === 'buy') s = act(s, 'p1', { type: 'declineBuy' });
    if (s.auction) s = tick(s, s.auction.endsAt);
    s = act(s, 'p1', { type: 'endTurn' }, T0 + 60_000);
    expect(s.pending).toMatchObject({ kind: 'leaseBuyout', playerId: 'p2', leaseId: 'l1' });
    expect(actFail(s, 'p2', { type: 'roll' })).toMatch(/decision/);
    const bought = act(s, 'p2', { type: 'leaseBuyoutRespond', buy: true });
    expect(bought.tiles[USA]).toMatchObject({ owner: 'p2', leaseId: null });
    expect(player(bought, 'p2').cash).toBe(1500 - 50 - 300);
    expect(player(bought, 'p1').cash).toBe(1500 + 50 + 300);
    const declined = act(s, 'p2', { type: 'leaseBuyoutRespond', buy: false });
    expect(declined.tiles[USA]).toMatchObject({ owner: 'p1', leaseId: null });
    expect(declined.leases).toHaveLength(0);
  });

  it('ends the lease and creates a debt when the tenant cannot pay', () => {
    let s = setupGame(2);
    activeLease(s, null, 0);
    player(s, 'p2').cash = 20;
    forceDice(s, 1, 2);
    s = act(s, 'p1', { type: 'roll' });
    if (s.pending?.kind === 'buy') s = act(s, 'p1', { type: 'declineBuy' });
    if (s.auction) s = tick(s, s.auction.endsAt);
    s = act(s, 'p1', { type: 'endTurn' }, T0 + 60_000);
    expect(s.leases).toHaveLength(0);
    expect(s.tiles[USA]?.leaseId).toBeNull();
    expect(s.debts[0]).toMatchObject({ debtorId: 'p2', creditor: 'p1', amount: 50 });
  });

  it('charges twice the rent to end a lease early', () => {
    let s = setupGame(2);
    activeLease(s, null, 1);
    s = act(s, 'p1', { type: 'terminateLease', leaseId: 'l1' });
    expect(player(s, 'p1').cash).toBe(1400);
    expect(player(s, 'p2').cash).toBe(1600);
    expect(s.tiles[USA]?.leaseId).toBeNull();
  });

  it('ends the lease and returns the property to the bank when the owner goes bankrupt', () => {
    let s = setupGame(3);
    activeLease(s, null, 1);
    player(s, 'p1').cash = 0;
    s.debts.push({ id: 'dx', debtorId: 'p1', creditor: 'p3', amount: 999, reason: 'test' });
    s = act(s, 'p1', { type: 'declareBankruptcy' });
    expect(s.tiles[USA]).toMatchObject({ owner: null, leaseId: null });
    expect(s.leases).toHaveLength(0);
    expect(player(s, 'p3').cash).toBe(1500 + 999);
  });
});

describe('ability cards', () => {
  it('Shield cancels a rent payment, or the player can decline and pay', () => {
    let s = setupGame(2);
    give(s, 'p2', [INDIA]);
    card(s, 'p1', 'shield');
    forceDice(s, 1, 2);
    s = act(s, 'p1', { type: 'roll' });
    expect(s.pending).toMatchObject({ kind: 'reaction', card: 'shield', playerId: 'p1' });
    const used = act(s, 'p1', { type: 'reactionRespond', use: true });
    expect(player(used, 'p1').cash).toBe(1500);
    expect(player(used, 'p1').cards).toHaveLength(0);
    expect(used.turn.stage).toBe('postRoll');
    const paid = act(s, 'p1', { type: 'reactionRespond', use: false });
    expect(player(paid, 'p1').cash).toBe(1500 - (tileDef(INDIA).rents?.[0] ?? 0));
    expect(player(paid, 'p1').cards).toHaveLength(1);
  });

  it('Tax Haven skips a tax', () => {
    let s = setupGame(2);
    card(s, 'p1', 'taxHaven');
    player(s, 'p1').position = 1;
    forceDice(s, 1, 2);
    s = act(s, 'p1', { type: 'roll' });
    expect(s.pending).toMatchObject({ kind: 'reaction', card: 'taxHaven' });
    s = act(s, 'p1', { type: 'reactionRespond', use: true });
    expect(player(s, 'p1').cash).toBe(1500);
  });

  it('Sabotage destroys a building unless the owner has Insurance', () => {
    let s = setupGame(2);
    give(s, 'p2', [ETHIOPIA, TANZANIA, KENYA]);
    s.tiles[ETHIOPIA]!.level = 2;
    const sab = card(s, 'p1', 'sabotage');
    expect(actFail(s, 'p1', { type: 'playCard', cardId: sab, target: { tile: TANZANIA } })).toMatch(/building/);
    const hit = act(s, 'p1', { type: 'playCard', cardId: sab, target: { tile: ETHIOPIA } });
    expect(hit.tiles[ETHIOPIA]?.level).toBe(1);
    card(s, 'p2', 'insurance');
    s = act(s, 'p1', { type: 'playCard', cardId: sab, target: { tile: ETHIOPIA } });
    expect(s.pending).toMatchObject({ kind: 'reaction', card: 'insurance', playerId: 'p2' });
    const saved = act(s, 'p2', { type: 'reactionRespond', use: true });
    expect(saved.tiles[ETHIOPIA]?.level).toBe(2);
  });

  it('Teleport moves to the chosen tile and resolves it, but not out of detention', () => {
    let s = setupGame(2);
    const tp = card(s, 'p1', 'teleport');
    const r = act(s, 'p1', { type: 'playCard', cardId: tp, target: { tile: USA } });
    expect(player(r, 'p1').position).toBe(USA);
    expect(r.pending).toMatchObject({ kind: 'buy', tile: USA });
    expect(player(r, 'p1').cash).toBe(1500);
    player(s, 'p1').jailed = true;
    expect(actFail(s, 'p1', { type: 'playCard', cardId: tp, target: { tile: USA } })).toMatch(/detention/);
  });

  it('Lucky Dice offers two rolls to choose from', () => {
    let s = setupGame(2);
    const ld = card(s, 'p1', 'luckyDice');
    s = act(s, 'p1', { type: 'playCard', cardId: ld });
    forceDice(s, 1, 2, 3, 4);
    s = act(s, 'p1', { type: 'roll' });
    expect(s.pending).toMatchObject({ kind: 'diceChoice', options: [[1, 2], [3, 4]] });
    s = act(s, 'p1', { type: 'chooseDice', index: 1 });
    expect(player(s, 'p1').position).toBe(7);
  });

  it('Lawyer frees a detained player', () => {
    let s = setupGame(2);
    Object.assign(player(s, 'p1'), { jailed: true, position: 10 });
    const lw = card(s, 'p1', 'lawyer');
    s = act(s, 'p1', { type: 'playCard', cardId: lw });
    expect(player(s, 'p1').jailed).toBe(false);
  });

  it('Pickpocket steals a card and Bargain buys at half price', () => {
    let s = setupGame(2);
    const st = card(s, 'p1', 'steal');
    expect(actFail(s, 'p1', { type: 'playCard', cardId: st, target: { playerId: 'p2' } })).toMatch(/no cards/);
    card(s, 'p2', 'shield', 'victim-card');
    const stolen = act(s, 'p1', { type: 'playCard', cardId: st, target: { playerId: 'p2' } });
    expect(player(stolen, 'p1').cards.map((c) => c.id)).toEqual(['victim-card']);
    expect(player(stolen, 'p2').cards).toHaveLength(0);

    let b = setupGame(2);
    const bg = card(b, 'p1', 'bargain');
    expect(actFail(b, 'p1', { type: 'playCard', cardId: bg })).toMatch(/deciding whether to buy/);
    forceDice(b, 1, 2);
    b = act(b, 'p1', { type: 'roll' });
    b = act(b, 'p1', { type: 'playCard', cardId: bg });
    expect(b.tiles[INDIA]?.owner).toBe('p1');
    expect(player(b, 'p1').cash).toBe(1500 - 35);
  });

  it('allows one card per turn and never lets reaction cards be played actively', () => {
    let s = setupGame(2);
    const a = card(s, 'p1', 'luckyDice', 'a');
    const b = card(s, 'p1', 'doubleRent', 'b');
    const sh = card(s, 'p1', 'shield', 'sh');
    give(s, 'p1', [NEPAL]);
    expect(actFail(s, 'p1', { type: 'playCard', cardId: sh })).toMatch(/automatically/);
    s = act(s, 'p1', { type: 'playCard', cardId: a });
    expect(actFail(s, 'p1', { type: 'playCard', cardId: b, target: { tile: NEPAL } })).toMatch(/one card per turn/);
    expect(actFail(s, 'p2', { type: 'playCard', cardId: 'nope' })).toMatch(/don't have/);
  });

  it('Double Rent doubles rent until the player’s next turn', () => {
    let s = setupGame(2);
    give(s, 'p1', [NEPAL]);
    const dr = card(s, 'p1', 'doubleRent');
    const base = calcRent(s, NEPAL, 7);
    s = act(s, 'p1', { type: 'playCard', cardId: dr, target: { tile: NEPAL } });
    expect(calcRent(s, NEPAL, 7)).toBe(base * 2);
    forceDice(s, 1, 2);
    s = act(s, 'p1', { type: 'roll' });
    if (s.pending?.kind === 'buy') s = act(s, 'p1', { type: 'declineBuy' });
    if (s.auction) s = tick(s, s.auction.endsAt);
    s = act(s, 'p1', { type: 'endTurn' }, T0 + 20_000);
    expect(calcRent(s, NEPAL, 7)).toBe(base * 2);
    // p2 ends their turn; when p1's turn starts the effect is removed.
    s.turn.stage = 'postRoll';
    s = act(s, 'p2', { type: 'endTurn' }, T0 + 20_000);
    expect(calcRent(s, NEPAL, 7)).toBe(base);
  });
});

describe('ghosts', () => {
  function withGhost(): GameState {
    const s = setupGame(3);
    const ghost = player(s, 'p3');
    Object.assign(ghost, { status: 'ghost', cash: 0, ghost: { readyRound: 2, lastTargetId: null }, bankruptOrder: 1 });
    s.bankruptCount = 1;
    return s;
  }

  it('waits for the recharge before acting', () => {
    const s = withGhost();
    expect(actFail(s, 'p3', { type: 'ghostCurse', playerId: 'p1' })).toMatch(/recharge in round 2/);
    expect(actFail(s, 'p1', { type: 'ghostCurse', playerId: 'p2' })).toMatch(/Only ghosts/);
    expect(actFail(s, 'p3', { type: 'roll' })).toMatch(/no longer playing/);
  });

  it('haunts a property for one round and cannot target the same player twice in a row', () => {
    let s = withGhost();
    s.round = 2;
    give(s, 'p2', [NEPAL]);
    const base = calcRent(s, NEPAL, 7);
    s = act(s, 'p3', { type: 'ghostHaunt', tile: NEPAL });
    expect(calcRent(s, NEPAL, 7)).toBe(Math.round(base / 2));
    expect(player(s, 'p3').ghost).toEqual({ readyRound: 4, lastTargetId: 'p2' });
    // One full round later (2 active players = 2 turns) the haunt is gone.
    s.turn.stage = 'postRoll';
    s = act(s, 'p1', { type: 'endTurn' });
    expect(calcRent(s, NEPAL, 7)).toBe(Math.round(base / 2));
    s.turn.stage = 'postRoll';
    s = act(s, 'p2', { type: 'endTurn' });
    expect(calcRent(s, NEPAL, 7)).toBe(base);
    s.round = 4;
    expect(actFail(s, 'p3', { type: 'ghostCurse', playerId: 'p2' })).toMatch(/same player twice/);
    expect(applyAction(s, 'p3', { type: 'ghostCurse', playerId: 'p1' }, T0).ok).toBe(true);
  });

  it('nudges a move and curses a roll', () => {
    let s = withGhost();
    s.round = 2;
    s = act(s, 'p3', { type: 'ghostNudge', playerId: 'p1', dir: 1 });
    give(s, 'p2', [1, 3, 5, 6, 8]);
    forceDice(s, 1, 2);
    const moved = act(s, 'p1', { type: 'roll' });
    expect(player(moved, 'p1').position).toBe(4);
    expect(player(moved, 'p1').rollMods.nudge).toBe(0);

    let c = withGhost();
    c.round = 2;
    c = act(c, 'p3', { type: 'ghostCurse', playerId: 'p1' });
    forceDice(c, 1, 2, 2, 3);
    c = act(c, 'p1', { type: 'roll' });
    expect(c.turn.lastDice).toEqual([2, 3]);
    expect(player(c, 'p1').rollMods.curse).toBe(false);
  });
});

describe('match length', () => {
  it('ends after the last round and ranks by net worth', () => {
    let s = setupGame(2, { maxRounds: 2 });
    give(s, 'p2', [USA]);
    const finish = (st: GameState, id: string) => {
      st.turn.stage = 'postRoll';
      return act(st, id, { type: 'endTurn' });
    };
    expect(isFinalRounds(s)).toBe(true);
    s = finish(s, 'p1');
    s = finish(s, 'p2');
    expect(s.round).toBe(2);
    s = finish(s, 'p1');
    s = finish(s, 'p2');
    expect(s.phase).toBe('ended');
    expect(s.endReason).toBe('rounds');
    expect(s.winnerId).toBe('p2');
    expect(s.standings).toEqual([
      { playerId: 'p2', netWorth: 1500 + 400, rank: 1 },
      { playerId: 'p1', netWorth: 1500, rank: 2 },
    ]);
  });

  it('flags the final three rounds', () => {
    const s = setupGame(2, { maxRounds: 20 });
    s.round = 17;
    expect(isFinalRounds(s)).toBe(false);
    s.round = 18;
    expect(isFinalRounds(s)).toBe(true);
    s.settings.maxRounds = 0;
    expect(isFinalRounds(s)).toBe(false);
  });
});

describe('timers', () => {
  it('has no deadline for connected players without a turn timer', () => {
    const s = createGame({ id: 'g', players: players(2), seed: 1, now: T0 });
    expect(s.deadline).toBeNull();
    const timed = createGame({ id: 'g', players: players(2), settings: { turnTimer: 60 }, seed: 1, now: T0 });
    expect(timed.deadline?.at).toBe(T0 + 60_000);
  });

  it('auto-plays when the turn timer runs out', () => {
    let s = connect(setupGame(2, { turnTimer: 30 }), 'p1');
    expect(s.deadline).toMatchObject({ playerId: 'p1', at: T0 + 30_000 });
    forceDice(s, 1, 2);
    s = tick(s, T0 + 30_000);
    // Rolled, landed on Chile, timer for the buy decision starts.
    expect(player(s, 'p1').position).toBe(INDIA);
    expect(s.deadline?.at).toBe(T0 + 60_000);
    s = tick(s, T0 + 60_000);
    expect(s.tiles[INDIA]?.owner).toBeNull();
    expect(s.auction).not.toBeNull();
    checkInvariants(s);
  });

  it('auto-plays for a disconnected player even without a turn timer', () => {
    let s = connect(setupGame(2), 'p1', false);
    // The first decision after dropping out gets the long grace period.
    expect(s.deadline).toMatchObject({ playerId: 'p1', at: T0 + AFK_GRACE_MS });
    forceDice(s, 1, 2);
    s = tick(s, T0 + AFK_GRACE_MS);
    expect(player(s, 'p1').position).toBe(INDIA);
    // After that, auto-play keeps their turns short.
    expect(player(s, 'p1').afk?.graceUsed).toBe(true);
    expect(s.deadline).toMatchObject({ playerId: 'p1', at: T0 + AFK_GRACE_MS + DISCONNECTED_TIMEOUT_MS });
    // Reconnecting removes the timer and resets the grace period.
    s = connect(s, 'p1', true);
    expect(s.deadline).toBeNull();
    expect(player(s, 'p1').afk).toBeNull();
  });

  describe('waiting for a player who dropped out', () => {
    it('adds 90 seconds when a majority of the connected humans vote for it', () => {
      let s = connect(setupGame(4), 'p1', false);
      // Three connected humans can vote, so two votes are needed.
      s = act(s, 'p2', { type: 'voteAfkTime' });
      expect(s.deadline?.at).toBe(T0 + AFK_GRACE_MS);
      expect(player(s, 'p1').afk?.votes).toEqual(['p2']);
      expect(actFail(s, 'p2', { type: 'voteAfkTime' })).toMatch(/already voted/);
      s = act(s, 'p3', { type: 'voteAfkTime' });
      expect(s.deadline?.at).toBe(T0 + AFK_GRACE_MS + AFK_EXTENSION_MS);
      expect(player(s, 'p1').afk).toMatchObject({ extensions: 1, votes: [] });
    });

    it('lets a single other human add time in a two-player game', () => {
      let s = connect(setupGame(2), 'p1', false);
      s = act(s, 'p2', { type: 'voteAfkTime' });
      expect(s.deadline?.at).toBe(T0 + AFK_GRACE_MS + AFK_EXTENSION_MS);
    });

    it(`allows at most ${AFK_MAX_EXTENSIONS} extensions per disconnect`, () => {
      let s = connect(setupGame(2), 'p1', false);
      for (let i = 0; i < AFK_MAX_EXTENSIONS; i++) s = act(s, 'p2', { type: 'voteAfkTime' });
      expect(s.deadline?.at).toBe(T0 + AFK_GRACE_MS + AFK_MAX_EXTENSIONS * AFK_EXTENSION_MS);
      expect(actFail(s, 'p2', { type: 'voteAfkTime' })).toMatch(/already got/);
    });

    it('refuses votes when nobody is disconnected, and from the player who is away', () => {
      const s = setupGame(2);
      expect(actFail(s, 'p2', { type: 'voteAfkTime' })).toMatch(/Nobody is waiting/);
      const away = connect(setupGame(2), 'p1', false);
      expect(actFail(away, 'p1', { type: 'voteAfkTime' })).toMatch(/yourself/);
    });

    it('does not let bots vote', () => {
      const s = connect(createGame({ id: 'afk', players: [...players(1), ...players(2, { bots: true }).slice(1)], seed: 3, now: T0 }), 'p1', false);
      expect(actFail(s, 'p2', { type: 'voteAfkTime' })).toMatch(/cannot vote/);
    });
  });

  it('declines a reaction when its short timer runs out', () => {
    let s = setupGame(2);
    give(s, 'p2', [INDIA]);
    card(s, 'p1', 'shield');
    forceDice(s, 1, 2);
    s = act(s, 'p1', { type: 'roll' });
    expect(s.deadline).toMatchObject({ playerId: 'p1', at: T0 + REACTION_TIMEOUT_MS });
    s = tick(s, T0 + REACTION_TIMEOUT_MS);
    expect(s.pending).toBeNull();
    expect(player(s, 'p1').cards).toHaveLength(1);
    expect(player(s, 'p1').cash).toBe(1500 - (tileDef(INDIA).rents?.[0] ?? 0));
  });

  it('sells assets for a timed-out debtor, or declares bankruptcy if that is not enough', () => {
    let s = setupGame(3, { turnTimer: 30 });
    give(s, 'p1', [ETHIOPIA, SOUTH_KOREA]);
    player(s, 'p1').cash = 0;
    s.debts.push({ id: 'd1', debtorId: 'p1', creditor: 'p2', amount: 60, reason: 'test' });
    s = connect(s, 'p1');
    expect(s.deadline).toMatchObject({ playerId: 'p1', at: T0 + 30_000 });
    s = tick(s, T0 + 30_000);
    expect(s.debts).toHaveLength(0);
    expect(player(s, 'p1').status).toBe('active');
    expect(s.tiles[ETHIOPIA]?.mortgaged).toBe(true);

    let t = setupGame(3, { turnTimer: 30 });
    player(t, 'p1').cash = 0;
    t.debts.push({ id: 'd1', debtorId: 'p1', creditor: 'p2', amount: 5000, reason: 'test' });
    t = tick(connect(t, 'p1'), T0 + 30_000);
    expect(player(t, 'p1').status).toBe('ghost');
  });

  it('forfeits a player who leaves, returning their property to the bank', () => {
    let s = setupGame(3);
    give(s, 'p2', [ETHIOPIA]);
    const res = applySystemAction(s, { type: 'leave', playerId: 'p2' }, T0);
    if (!res.ok) throw new Error(res.error);
    s = res.state;
    expect(player(s, 'p2').status).toBe('left');
    expect(s.tiles[ETHIOPIA]?.owner).toBeNull();
    checkInvariants(s);
  });
});

describe('World News events', () => {
  function eventGame(): GameState {
    const s = setupGame(3);
    give(s, 'p2', [ETHIOPIA, TANZANIA, KENYA, 5, 12]);
    s.tiles[ETHIOPIA]!.level = 1;
    s.tiles[TANZANIA]!.level = 1;
    s.tiles[KENYA]!.level = 1;
    give(s, 'p3', [NEPAL]);
    s.tiles[NEPAL]!.mortgaged = true;
    give(s, 'p1', [SOUTH_KOREA]);
    player(s, 'p1').shares = 3;
    player(s, 'p1').position = 14;
    player(s, 'p2').cards.push({ id: 'ins', type: 'insurance' });
    return s;
  }

  /** Resolve every pending decision in the most neutral way. */
  function drain(s: GameState, choice: number): GameState {
    for (let i = 0; i < 20; i++) {
      const p = s.pending;
      if (s.auction) {
        s = tick(s, s.auction.endsAt);
        continue;
      }
      if (!p) break;
      const action: Action =
        p.kind === 'eventChoice' ? { type: 'chooseEventOption', option: choice }
        : p.kind === 'buy' ? { type: 'declineBuy' }
        : p.kind === 'reaction' ? { type: 'reactionRespond', use: false }
        : p.kind === 'blackMarket' ? { type: 'blackMarketSkip' }
        : p.kind === 'casino' ? { type: 'casinoSkip' }
        : p.kind === 'stock' ? { type: 'stockDone' }
        : p.kind === 'diceChoice' ? { type: 'chooseDice', index: 0 }
        : { type: 'leaseBuyoutRespond', buy: false };
      s = act(s, p.playerId, action, T0);
    }
    return s;
  }

  for (const event of EVENTS) {
    const options = event.options?.length ?? 1;
    for (let opt = 0; opt < options; opt++) {
      it(`${event.id}${event.options ? ` (option ${opt + 1})` : ''} applies cleanly`, () => {
        let s = eventGame();
        s.eventDeck = [event.id];
        forceDice(s, 1, 2);
        s = act(s, 'p1', { type: 'roll' });
        expect(s.news?.eventId).toBe(event.id);
        s = drain(s, opt);
        checkInvariants(s);
        expect(s.news?.text.length).toBeGreaterThan(0);
        expect(s.pending).toBeNull();
      });
    }
  }

  it('refuses an option the player cannot afford', () => {
    let s = eventGame();
    s.eventDeck = ['startupPitch'];
    player(s, 'p1').cash = 100;
    forceDice(s, 1, 2);
    s = act(s, 'p1', { type: 'roll' });
    expect(actFail(s, 'p1', { type: 'chooseEventOption', option: 0 })).toMatch(/can't pick/);
    s = act(s, 'p1', { type: 'chooseEventOption', option: 1 });
    expect(s.pending).toBeNull();
  });

  it('applies timed global effects and removes them when they expire', () => {
    let s = eventGame();
    s.eventDeck = ['marketCrash'];
    give(s, 'p3', [INDIA]);
    const before = calcRent(s, INDIA, 7);
    forceDice(s, 1, 2);
    s = act(s, 'p1', { type: 'roll' });
    expect(calcRent(s, INDIA, 7)).toBe(Math.round(before / 2));
    s.round = 3;
    expect(calcRent(s, INDIA, 7)).toBe(before);
  });
});

describe('stock exchange, casino and black market', () => {
  it('trades shares at the exchange, and lets debtors sell anywhere', () => {
    let s = setupGame(2);
    player(s, 'p1').position = 31;
    forceDice(s, 1, 1);
    // From 31 with doubles 1+1 we land on 33 (Stock Exchange).
    s = act(s, 'p1', { type: 'roll' });
    expect(s.pending).toMatchObject({ kind: 'stock' });
    const price = s.stock.price;
    s = act(s, 'p1', { type: 'stockBuy', shares: 5 });
    expect(player(s, 'p1')).toMatchObject({ shares: 5, cash: 1500 - 5 * price });
    expect(actFail(s, 'p1', { type: 'stockBuy', shares: 999 })).toMatch(/enough cash/);
    s = act(s, 'p1', { type: 'stockSell', shares: 2 });
    s = act(s, 'p1', { type: 'stockDone' });
    expect(actFail(s, 'p1', { type: 'stockSell', shares: 1 })).toMatch(/Stock Exchange/);
    s.debts.push({ id: 'd', debtorId: 'p1', creditor: 'bank', amount: 99_999, reason: 't' });
    expect(applyAction(s, 'p1', { type: 'stockSell', shares: 1 }, T0).ok).toBe(true);
  });

  it('settles casino bets as either a win or a loss of the right size', () => {
    for (let seed = 1; seed < 40; seed++) {
      let s = setupGame(2, {}, seed);
      player(s, 'p1').position = 20;
      forceDice(s, 1, 1);
      s = act(s, 'p1', { type: 'roll' });
      expect(s.pending).toMatchObject({ kind: 'casino' });
      expect(actFail(s, 'p1', { type: 'casinoBet', mode: 'flip', amount: 301 })).toMatch(/between/);
      s.rng = seed * 7919;
      s = act(s, 'p1', { type: 'casinoBet', mode: 'longshot', amount: 100 });
      expect([1500 - 100, 1500 + 400]).toContain(player(s, 'p1').cash);
    }
  });

  it('sells a card at the black market, and has nothing for a full hand', () => {
    let s = setupGame(2);
    player(s, 'p1').position = 5;
    give(s, 'p2', [5]);
    forceDice(s, 1, 1);
    s = act(s, 'p1', { type: 'roll' });
    expect(s.pending).toMatchObject({ kind: 'blackMarket' });
    const offer = s.pending?.kind === 'blackMarket' ? s.pending.offers[0] : undefined;
    expect(offer).toBeDefined();
    s = act(s, 'p1', { type: 'blackMarketBuy', index: 0 });
    expect(player(s, 'p1').cards.map((c) => c.type)).toEqual([offer!.type]);
    expect(player(s, 'p1').cash).toBe(1500 - offer!.price);

    let full = setupGame(2);
    player(full, 'p1').position = 5;
    player(full, 'p1').cards = [
      { id: 'a', type: 'shield' },
      { id: 'b', type: 'shield' },
      { id: 'c', type: 'shield' },
    ];
    forceDice(full, 1, 1);
    full = act(full, 'p1', { type: 'roll' });
    expect(full.pending).toBeNull();
  });
});

describe('hidden information', () => {
  it("hides other players' cards, the RNG and the event deck", () => {
    const s = setupGame(2);
    player(s, 'p1').cards.push({ id: 'secret', type: 'shield' });
    player(s, 'p2').cards.push({ id: 'mine', type: 'teleport' });
    const v = viewFor(s, 'p2');
    expect(JSON.stringify(v)).not.toContain('secret');
    expect(v.players.find((p) => p.id === 'p1')?.cardCount).toBe(1);
    expect(v.players.find((p) => p.id === 'p2')?.cards).toEqual([{ id: 'mine', type: 'teleport' }]);
    expect('rng' in v).toBe(false);
    expect('eventDeck' in v).toBe(false);
    expect(v.you).toBe('p2');
  });
});
