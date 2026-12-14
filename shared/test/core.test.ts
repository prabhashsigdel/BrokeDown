import { describe, expect, it } from 'vitest';
import {
  AUCTION_DURATION_MS,
  BOARD,
  COUNTRY_TILES,
  REGIONS,
  START_SALARY,
  applyAction,
  calcRent,
  rentTable,
  tick,
  tileDef,
} from '../src/index.js';
import { T0, act, actFail, forceDice, give, player, setupGame } from './helpers.js';

const NEPAL = 1;
const INDIA = 3;
const ETHIOPIA = 26;
const TANZANIA = 27;
const KENYA = 29;
const AIRPORT_A = 5;
const AIRPORT_B = 15;
const SOLAR = 12;
const OIL = 28;

describe('board', () => {
  it('has the planned layout', () => {
    expect(BOARD).toHaveLength(40);
    expect(COUNTRY_TILES).toHaveLength(22);
    expect(BOARD.filter((t) => t.type === 'airport')).toHaveLength(4);
    expect(BOARD.filter((t) => t.type === 'energy')).toHaveLength(2);
    expect(BOARD.filter((t) => t.type === 'news')).toHaveLength(3);
    expect(BOARD.filter((t) => t.type === 'tax')).toHaveLength(2);
    expect([0, 10, 20, 30].map((i) => BOARD[i]?.type)).toEqual(['start', 'detained', 'summit', 'deported']);
    BOARD.forEach((t, i) => expect(t.index).toBe(i));
  });

  it('assigns every country to exactly the region that lists it', () => {
    const listed = Object.values(REGIONS).flatMap((r) => r.tiles);
    expect(listed.sort((a, b) => a - b)).toEqual(COUNTRY_TILES);
    for (const r of Object.values(REGIONS)) for (const i of r.tiles) expect(tileDef(i).region).toBe(r.id);
  });

  it('has rents that rise with every building level and with price', () => {
    // Prices follow each country's wealth, not board order, so compare in price order.
    let prevHotel = 0;
    const byPrice = [...COUNTRY_TILES].sort((a, b) => (tileDef(a).price ?? 0) - (tileDef(b).price ?? 0));
    for (const i of byPrice) {
      const rents = tileDef(i).rents ?? [];
      expect(rents).toHaveLength(6);
      for (let lvl = 1; lvl < rents.length; lvl++) expect(rents[lvl]).toBeGreaterThan(rents[lvl - 1] ?? 0);
      expect(rents[5]).toBeGreaterThanOrEqual(prevHotel);
      prevHotel = rents[5] ?? 0;
    }
    expect(rentTable(400)[0]).toBe(48);
    // The most expensive country tops out below twice the starting cash.
    expect(rentTable(400)).toEqual([48, 320, 960, 2110, 2530, 2910]);
  });
});

describe('moving and buying', () => {
  it('moves by the dice and offers an unowned property', () => {
    let s = setupGame();
    forceDice(s, 1, 2);
    s = act(s, 'p1', { type: 'roll' });
    expect(player(s, 'p1').position).toBe(INDIA);
    expect(s.pending).toMatchObject({ kind: 'buy', tile: INDIA, playerId: 'p1' });
    expect(s.turn.stage).toBe('resolving');
    s = act(s, 'p1', { type: 'buy' });
    expect(s.tiles[INDIA]?.owner).toBe('p1');
    expect(player(s, 'p1').cash).toBe(1500 - 70);
    expect(s.turn.stage).toBe('postRoll');
    s = act(s, 'p1', { type: 'endTurn' });
    expect(s.turn.playerId).toBe('p2');
    expect(s.turn.stage).toBe('preRoll');
  });

  it("rejects actions out of turn or order", () => {
    let s = setupGame();
    expect(actFail(s, 'p2', { type: 'roll' })).toMatch(/not your turn/);
    expect(actFail(s, 'p1', { type: 'endTurn' })).toMatch(/roll first/);
    forceDice(s, 1, 2);
    s = act(s, 'p1', { type: 'roll' });
    expect(actFail(s, 'p1', { type: 'roll' })).toMatch(/already rolled|decision/);
    expect(actFail(s, 'p1', { type: 'endTurn' })).toMatch(/decision/);
  });

  it('pays the salary and gives a card when passing Start', () => {
    let s = setupGame();
    player(s, 'p1').position = 38;
    forceDice(s, 1, 2);
    s = act(s, 'p1', { type: 'roll' });
    expect(player(s, 'p1').position).toBe(1);
    expect(player(s, 'p1').cash).toBe(1500 + START_SALARY);
    expect(player(s, 'p1').cards).toHaveLength(1);
  });

  it('gives an extra roll on doubles and detains after three doubles', () => {
    let s = setupGame();
    give(s, 'p2', [1, 3, 5, 6, 8, 9, 11, 12, 13, 14, 15, 16, 18, 19]); // avoid buy prompts
    player(s, 'p2').cash = 5000;
    forceDice(s, 3, 3);
    s = act(s, 'p1', { type: 'roll' }); // lands on 6 (Kenya, owned by p2)
    expect(s.turn.stage).toBe('preRoll');
    forceDice(s, 2, 2);
    s = act(s, 'p1', { type: 'roll' }); // 10 Detained (just visiting)
    expect(s.turn.stage).toBe('preRoll');
    forceDice(s, 1, 1);
    s = act(s, 'p1', { type: 'roll' });
    expect(player(s, 'p1').jailed).toBe(true);
    expect(player(s, 'p1').position).toBe(10);
    expect(s.turn.stage).toBe('postRoll');
  });

  it('auctions a declined property and sells it to the highest bidder', () => {
    let s = setupGame(3);
    forceDice(s, 1, 2);
    s = act(s, 'p1', { type: 'roll' });
    s = act(s, 'p1', { type: 'declineBuy' });
    expect(s.auction).toMatchObject({ tile: INDIA, sellerId: null, minBid: 10 });
    expect(actFail(s, 'p1', { type: 'endTurn' })).toMatch(/auction/);
    s = act(s, 'p2', { type: 'bid', amount: 10 }, T0 + 1000);
    expect(actFail(s, 'p3', { type: 'bid', amount: 15 }, T0 + 2000)).toMatch(/at least \$20/);
    s = act(s, 'p3', { type: 'bid', amount: 40 }, T0 + 2000);
    expect(actFail(s, 'p3', { type: 'bid', amount: 60 }, T0 + 2500)).toMatch(/highest bid/);
    s = act(s, 'p1', { type: 'bid', amount: 50 }, T0 + 9000);
    // A late bid extends the timer to 5 seconds after the bid.
    expect(s.auction?.endsAt).toBe(T0 + 14_000);
    expect(tick(s, T0 + 13_999)).toBe(s);
    s = tick(s, T0 + 14_000);
    expect(s.auction).toBeNull();
    expect(s.tiles[INDIA]?.owner).toBe('p1');
    expect(player(s, 'p1').cash).toBe(1450);
    expect(s.turn.stage).toBe('postRoll');
  });

  it('leaves the property unowned when nobody bids', () => {
    let s = setupGame();
    forceDice(s, 1, 2);
    s = act(s, 'p1', { type: 'roll' });
    s = act(s, 'p1', { type: 'declineBuy' });
    s = tick(s, T0 + AUCTION_DURATION_MS);
    expect(s.auction).toBeNull();
    expect(s.tiles[INDIA]?.owner).toBeNull();
  });

  it('skips the auction when auctions are turned off', () => {
    let s = setupGame(2, { auctions: false });
    forceDice(s, 1, 2);
    s = act(s, 'p1', { type: 'roll' });
    s = act(s, 'p1', { type: 'declineBuy' });
    expect(s.auction).toBeNull();
    expect(s.turn.stage).toBe('postRoll');
  });
});

describe('rent', () => {
  it('charges base rent, doubled for a full region, and building rents', () => {
    let s = setupGame();
    give(s, 'p2', [INDIA]);
    forceDice(s, 1, 2);
    let r = act(s, 'p1', { type: 'roll' });
    const base = tileDef(INDIA).rents?.[0] ?? 0;
    expect(player(r, 'p1').cash).toBe(1500 - base);
    expect(player(r, 'p2').cash).toBe(1500 + base);

    give(s, 'p2', [NEPAL]);
    forceDice(s, 1, 2);
    r = act(s, 'p1', { type: 'roll' });
    expect(player(r, 'p1').cash).toBe(1500 - base * 2);

    s.tiles[INDIA]!.level = 2;
    s.tiles[NEPAL]!.level = 2;
    forceDice(s, 1, 2);
    r = act(s, 'p1', { type: 'roll' });
    expect(player(r, 'p1').cash).toBe(1500 - (tileDef(INDIA).rents?.[2] ?? 0));
  });

  it('charges nothing on a mortgaged property', () => {
    let s = setupGame();
    give(s, 'p2', [INDIA]);
    s.tiles[INDIA]!.mortgaged = true;
    forceDice(s, 1, 2);
    s = act(s, 'p1', { type: 'roll' });
    expect(player(s, 'p1').cash).toBe(1500);
  });

  it('scales airport rent with the number owned and energy rent with the dice', () => {
    const s = setupGame();
    give(s, 'p2', [AIRPORT_A]);
    expect(calcRent(s, AIRPORT_A, 7)).toBe(25);
    give(s, 'p2', [AIRPORT_B]);
    expect(calcRent(s, AIRPORT_A, 7)).toBe(50);
    give(s, 'p2', [SOLAR]);
    expect(calcRent(s, SOLAR, 8)).toBe(40);
    give(s, 'p2', [OIL]);
    expect(calcRent(s, SOLAR, 8)).toBe(96);
  });
});

describe('building', () => {
  it('needs the whole region, builds evenly, and stops at a hotel', () => {
    let s = setupGame();
    give(s, 'p1', [ETHIOPIA, TANZANIA]);
    expect(actFail(s, 'p1', { type: 'build', tile: ETHIOPIA })).toMatch(/whole country/);
    give(s, 'p1', [KENYA]);
    s = act(s, 'p1', { type: 'build', tile: ETHIOPIA });
    expect(s.tiles[ETHIOPIA]?.level).toBe(1);
    expect(player(s, 'p1').cash).toBe(1450);
    expect(actFail(s, 'p1', { type: 'build', tile: ETHIOPIA })).toMatch(/evenly/);
    for (let lvl = 0; lvl < 5; lvl++) {
      for (const t of [ETHIOPIA, TANZANIA, KENYA]) {
        if ((s.tiles[t]?.level ?? 0) <= lvl) s = act(s, 'p1', { type: 'build', tile: t });
      }
    }
    expect([ETHIOPIA, TANZANIA, KENYA].map((t) => s.tiles[t]?.level)).toEqual([5, 5, 5]);
    expect(actFail(s, 'p1', { type: 'build', tile: ETHIOPIA })).toMatch(/hotel/);
  });

  it('refunds 60% when demolishing, from the tallest property first', () => {
    let s = setupGame();
    give(s, 'p1', [ETHIOPIA, TANZANIA, KENYA]);
    s.tiles[ETHIOPIA]!.level = 2;
    s.tiles[TANZANIA]!.level = 1;
    s.tiles[KENYA]!.level = 1;
    expect(actFail(s, 'p1', { type: 'demolish', tile: TANZANIA })).toMatch(/evenly/);
    s = act(s, 'p1', { type: 'demolish', tile: ETHIOPIA });
    expect(player(s, 'p1').cash).toBe(1500 + 30);
    expect(s.tiles[ETHIOPIA]?.level).toBe(1);
  });

  it('only allows managing property on your own turn', () => {
    const s = setupGame();
    give(s, 'p2', [ETHIOPIA, TANZANIA, KENYA]);
    expect(actFail(s, 'p2', { type: 'build', tile: ETHIOPIA })).toMatch(/your turn/);
    expect(actFail(s, 'p2', { type: 'mortgage', tile: ETHIOPIA })).toMatch(/your turn/);
  });
});

describe('mortgages and selling to the bank', () => {
  it('lends 50% and charges 55% to lift a mortgage', () => {
    let s = setupGame();
    give(s, 'p1', [ETHIOPIA]);
    s = act(s, 'p1', { type: 'mortgage', tile: ETHIOPIA });
    expect(player(s, 'p1').cash).toBe(1550);
    expect(actFail(s, 'p1', { type: 'mortgage', tile: ETHIOPIA })).toMatch(/Already/);
    s = act(s, 'p1', { type: 'unmortgage', tile: ETHIOPIA });
    expect(player(s, 'p1').cash).toBe(1495);
  });

  it('blocks mortgaging and building across a region', () => {
    let s = setupGame();
    give(s, 'p1', [ETHIOPIA, TANZANIA, KENYA]);
    s.tiles[ETHIOPIA]!.level = 1;
    expect(actFail(s, 'p1', { type: 'mortgage', tile: TANZANIA })).toMatch(/Demolish/);
    s.tiles[ETHIOPIA]!.level = 0;
    s = act(s, 'p1', { type: 'mortgage', tile: TANZANIA });
    expect(actFail(s, 'p1', { type: 'build', tile: ETHIOPIA })).toMatch(/mortgages/);
  });

  it('buys property back at 60%, minus the mortgage if mortgaged', () => {
    let s = setupGame();
    give(s, 'p1', [ETHIOPIA, TANZANIA]);
    s = act(s, 'p1', { type: 'sellToBank', tile: ETHIOPIA });
    expect(player(s, 'p1').cash).toBe(1560);
    expect(s.tiles[ETHIOPIA]?.owner).toBeNull();
    s = act(s, 'p1', { type: 'mortgage', tile: TANZANIA }); // +55
    s = act(s, 'p1', { type: 'sellToBank', tile: TANZANIA }); // 66 - 55 = 11
    expect(player(s, 'p1').cash).toBe(1560 + 55 + 11);
    expect(s.tiles[TANZANIA]).toEqual({ owner: null, level: 0, mortgaged: false, leaseId: null });
  });
});

describe('debt and bankruptcy', () => {
  it('turns an unaffordable payment into a debt that blocks the game until paid', () => {
    let s = setupGame();
    give(s, 'p2', [NEPAL, INDIA]);
    give(s, 'p1', [ETHIOPIA]);
    player(s, 'p1').cash = 10;
    forceDice(s, 1, 2);
    s = act(s, 'p1', { type: 'roll' });
    const rent = (tileDef(INDIA).rents?.[0] ?? 0) * 2;
    expect(s.debts).toEqual([expect.objectContaining({ debtorId: 'p1', creditor: 'p2', amount: rent })]);
    expect(player(s, 'p1').cash).toBe(10);
    expect(actFail(s, 'p1', { type: 'endTurn' })).toMatch(/debt/);
    s = act(s, 'p1', { type: 'mortgage', tile: ETHIOPIA });
    expect(s.debts).toHaveLength(0);
    expect(player(s, 'p1').cash).toBe(10 + 50 - rent);
    expect(player(s, 'p2').cash).toBe(1500 + rent);
    s = act(s, 'p1', { type: 'endTurn' });
    expect(s.turn.playerId).toBe('p2');
  });

  it('lets a debtor manage property even when it is not their turn', () => {
    let s = setupGame(3);
    give(s, 'p2', [ETHIOPIA]);
    player(s, 'p2').cash = 5;
    s.debts.push({ id: 'dx', debtorId: 'p2', creditor: 'p1', amount: 20, reason: 'test' });
    s = act(s, 'p2', { type: 'mortgage', tile: ETHIOPIA });
    expect(s.debts).toHaveLength(0);
    expect(player(s, 'p1').cash).toBe(1520);
  });

  it('has the bank pay the creditor and take the properties on bankruptcy, turning the debtor into a ghost', () => {
    let s = setupGame(3);
    give(s, 'p2', [NEPAL, INDIA]);
    give(s, 'p1', [ETHIOPIA, TANZANIA, KENYA, AIRPORT_B]);
    s.tiles[ETHIOPIA]!.level = 1;
    s.tiles[TANZANIA]!.level = 1;
    s.tiles[KENYA]!.level = 1;
    s.tiles[AIRPORT_B]!.mortgaged = true;
    player(s, 'p1').cash = 3;
    player(s, 'p1').shares = 2;
    forceDice(s, 1, 2);
    s = act(s, 'p1', { type: 'roll' });
    const owed = s.debts[0]!.amount;
    expect(actFail(s, 'p3', { type: 'declareBankruptcy' })).toMatch(/while in debt/);
    s = act(s, 'p1', { type: 'declareBankruptcy' });
    const p1 = player(s, 'p1');
    expect(p1.status).toBe('ghost');
    expect(p1.cash).toBe(0);
    expect(p1.bankruptOrder).toBe(1);
    expect(p1.ghost?.readyRound).toBe(s.round + 1);
    // The bank pays exactly what was owed; the debtor's assets go to the bank.
    expect(player(s, 'p2').cash).toBe(1500 + owed);
    for (const t of [ETHIOPIA, TANZANIA, KENYA, AIRPORT_B]) {
      expect(s.tiles[t]).toEqual({ owner: null, level: 0, mortgaged: false, leaseId: null });
    }
    expect(s.debts).toHaveLength(0);
    expect(s.turn.playerId).toBe('p2');
    expect(s.phase).toBe('playing');
  });

  it('pays every player creditor in full when bankrupt with several debts', () => {
    let s = setupGame(3);
    player(s, 'p1').cash = 0;
    s.debts.push({ id: 'da', debtorId: 'p1', creditor: 'p2', amount: 300, reason: 'test' });
    s.debts.push({ id: 'db', debtorId: 'p1', creditor: 'p3', amount: 120, reason: 'test' });
    s.debts.push({ id: 'dc', debtorId: 'p1', creditor: 'bank', amount: 50, reason: 'test' });
    s = act(s, 'p1', { type: 'declareBankruptcy' });
    expect(player(s, 'p2').cash).toBe(1800);
    expect(player(s, 'p3').cash).toBe(1620);
    expect(s.debts).toHaveLength(0);
  });

  it('returns property to the bank when bankrupt to the bank', () => {
    let s = setupGame(3);
    give(s, 'p1', [ETHIOPIA]);
    s.tiles[ETHIOPIA]!.mortgaged = true;
    player(s, 'p1').cash = 0;
    player(s, 'p1').position = 1;
    forceDice(s, 1, 2); // Income Tax at 4
    s = act(s, 'p1', { type: 'roll' });
    expect(s.debts[0]).toMatchObject({ creditor: 'bank', amount: 150 });
    s = act(s, 'p1', { type: 'declareBankruptcy' });
    expect(s.tiles[ETHIOPIA]).toEqual({ owner: null, level: 0, mortgaged: false, leaseId: null });
  });

  it('ends the game when only one player is left', () => {
    let s = setupGame(2);
    give(s, 'p2', [NEPAL, INDIA]);
    player(s, 'p1').cash = 0;
    forceDice(s, 1, 2);
    s = act(s, 'p1', { type: 'roll' });
    s = act(s, 'p1', { type: 'declareBankruptcy' });
    expect(s.phase).toBe('ended');
    expect(s.endReason).toBe('lastStanding');
    expect(s.winnerId).toBe('p2');
    expect(s.standings?.map((x) => x.playerId)).toEqual(['p2', 'p1']);
    expect(applyAction(s, 'p2', { type: 'roll' }, T0)).toEqual({ ok: false, error: 'The game is over' });
  });
});

describe('detention', () => {
  it('detains on Deported and lets the player roll for doubles three times', () => {
    let s = setupGame();
    player(s, 'p1').position = 27;
    forceDice(s, 1, 2);
    s = act(s, 'p1', { type: 'roll' });
    expect(player(s, 'p1')).toMatchObject({ jailed: true, position: 10 });
    // Next turn of p1 (skip p2's turn).
    s.turn = { ...s.turn, stage: 'preRoll', lastDice: null, doublesCount: 0 };
    for (let attempt = 1; attempt <= 2; attempt++) {
      forceDice(s, 1, 2);
      s = act(s, 'p1', { type: 'roll' });
      expect(player(s, 'p1')).toMatchObject({ jailed: true, jailTurns: attempt, position: 10 });
      expect(s.turn.stage).toBe('postRoll');
      s.turn = { ...s.turn, stage: 'preRoll', lastDice: null };
    }
    const cash = player(s, 'p1').cash;
    forceDice(s, 1, 2);
    s = act(s, 'p1', { type: 'roll' });
    expect(player(s, 'p1')).toMatchObject({ jailed: false, jailTurns: 0, position: 13 });
    expect(player(s, 'p1').cash).toBeLessThanOrEqual(cash - 50);
  });

  it('frees the player on doubles without an extra roll', () => {
    let s = setupGame();
    Object.assign(player(s, 'p1'), { jailed: true, position: 10 });
    give(s, 'p2', [14]);
    forceDice(s, 2, 2);
    s = act(s, 'p1', { type: 'roll' });
    expect(player(s, 'p1')).toMatchObject({ jailed: false, position: 14 });
    expect(s.turn.stage).toBe('postRoll');
  });

  it('lets the player pay the fine before rolling', () => {
    let s = setupGame();
    Object.assign(player(s, 'p1'), { jailed: true, position: 10 });
    s = act(s, 'p1', { type: 'payJailFine' });
    expect(player(s, 'p1')).toMatchObject({ jailed: false, cash: 1450 });
    expect(s.turn.stage).toBe('preRoll');
  });
});
