// Bot decision making. `botAction` looks at the state and returns the single
// next action a bot wants to take, or null if it has nothing to do right now.
// Bots only ever return actions that are valid under the current rules; the
// simulation tests assert this.

import { BOARD_SIZE, CASINO_MAX_BET, MAX_CARDS, groupOf, isOwnable, tileDef } from './board.js';
import { getEvent } from './events.js';
import { liquidationStep } from './engine.js';
import {
  activePlayers,
  availableCash,
  buildBlocker,
  buildCost,
  calcRent,
  findPlayer,
  liquidationValue,
  netWorth,
  rentCollector,
  tileState,
  transferBlocker,
  unmortgageBlocker,
  unmortgageCost,
} from './rules.js';
import type { Action, BotLevel, CardType, GameState, Lease, Player, PlayerId, Trade } from './types.js';

interface Profile {
  /** Cash a bot keeps in reserve before buying. */
  buyReserve: number;
  /** Cash a bot keeps in reserve before building. */
  buildReserve: number;
  /** Multiplier on how much a bot will pay at auction. */
  auctionGreed: number;
  usesCards: boolean;
  usesStock: boolean;
}

const PROFILES: Record<BotLevel, Profile> = {
  easy: { buyReserve: 150, buildReserve: 300, auctionGreed: 0.85, usesCards: false, usesStock: false },
  normal: { buyReserve: 60, buildReserve: 150, auctionGreed: 1, usesCards: true, usesStock: true },
};

function profileOf(p: Player): Profile {
  return PROFILES[p.botLevel ?? 'normal'];
}

/** How many tiles of the group of `tile` a player owns. */
function ownedInGroup(state: GameState, playerId: PlayerId, tile: number): number {
  return groupOf(tile).filter((i) => tileState(state, i).owner === playerId).length;
}

/** Would owning `tile` complete a group for `playerId`? */
function completesGroup(state: GameState, playerId: PlayerId, tile: number): boolean {
  const group = groupOf(tile);
  return group.every((i) => i === tile || tileState(state, i).owner === playerId);
}

/** Would `tile` complete a group for any opponent of `playerId`? */
function blocksOpponent(state: GameState, playerId: PlayerId, tile: number): boolean {
  return activePlayers(state).some((p) => p.id !== playerId && completesGroup(state, p.id, tile));
}

/** A rough value of a tile to a player, used for auctions and trades. */
function tileValue(state: GameState, playerId: PlayerId, tile: number): number {
  const price = tileDef(tile).price ?? 0;
  let value = price;
  if (completesGroup(state, playerId, tile)) value *= 1.6;
  else if (ownedInGroup(state, playerId, tile) > 0) value *= 1.15;
  if (blocksOpponent(state, playerId, tile)) value *= 1.3;
  const t = tileState(state, tile);
  if (t.mortgaged) value -= Math.floor(price * 0.55);
  return Math.max(0, Math.floor(value));
}

export function botAction(state: GameState, botId: PlayerId): Action | null {
  if (state.phase !== 'playing') return null;
  const me = findPlayer(state, botId);
  if (!me) return null;
  if (me.status === 'ghost') return ghostMove(state, me);
  if (me.status !== 'active') return null;
  const prof = profileOf(me);

  // 1. Decisions waiting on me.
  const pend = state.pending;
  if (pend && pend.playerId === botId) return pendingMove(state, me, prof);

  // 2. Debts.
  const myDebts = state.debts.filter((d) => d.debtorId === botId);
  if (myDebts.length > 0) {
    const owed = myDebts.reduce((sum, d) => sum + d.amount, 0);
    if (liquidationValue(state, botId) < owed) return { type: 'declareBankruptcy' };
    return liquidationStep(state, botId) ?? { type: 'declareBankruptcy' };
  }

  // 3. Auctions.
  if (state.auction) return auctionMove(state, me, prof);

  // 4. Offers addressed to me.
  const trade = state.trades.find((t) => t.toId === botId);
  if (trade) return { type: 'respondTrade', tradeId: trade.id, accept: shouldAcceptTrade(state, me, trade) };
  const lease = state.leases.find((l) => l.status === 'offered' && l.tenantId === botId);
  if (lease) return { type: 'respondLease', leaseId: lease.id, accept: shouldAcceptLease(state, me, lease) };

  // 5. My turn.
  if (state.turn.playerId !== botId || state.pending || state.debts.length > 0) return null;
  const stage = state.turn.stage;
  if (stage === 'resolving') return null;

  const card = cardMove(state, me, prof);
  if (card) return card;

  const manage = manageMove(state, me, prof);
  if (manage) return manage;

  const proposal = tradeProposal(state, me, prof);
  if (proposal) return proposal;

  if (stage === 'preRoll') {
    if (me.jailed && availableCash(state, botId) >= 400 && state.round <= 12) return { type: 'payJailFine' };
    return { type: 'roll' };
  }
  return { type: 'endTurn' };
}

// ---------------------------------------------------------------------------

function pendingMove(state: GameState, me: Player, prof: Profile): Action {
  const pend = state.pending;
  if (!pend) return { type: 'endTurn' };
  const cash = availableCash(state, me.id);
  switch (pend.kind) {
    case 'buy': {
      const price = tileDef(pend.tile).price ?? 0;
      if (prof.usesCards && price >= 150 && cash >= Math.floor(price / 2) && state.turn.cardsPlayed.indexOf(me.id) === -1) {
        const bargain = me.cards.find((c) => c.type === 'bargain');
        if (bargain) return { type: 'playCard', cardId: bargain.id };
      }
      const wantIt = completesGroup(state, me.id, pend.tile) || blocksOpponent(state, me.id, pend.tile);
      if (cash >= price && (cash - price >= prof.buyReserve || (wantIt && cash - price >= 0))) return { type: 'buy' };
      return { type: 'declineBuy' };
    }
    case 'eventChoice':
      return { type: 'chooseEventOption', option: eventChoice(state, me, pend.eventId) };
    case 'blackMarket': {
      if (prof.usesCards && me.cards.length < MAX_CARDS) {
        const preference: CardType[] = ['shield', 'luckyDice', 'teleport', 'insurance', 'doubleRent', 'bargain', 'lawyer', 'sabotage', 'steal', 'taxHaven'];
        for (const type of preference) {
          const idx = pend.offers.findIndex((o) => o.type === type);
          const offer = pend.offers[idx];
          if (offer && cash - offer.price > 700) return { type: 'blackMarketBuy', index: idx };
        }
      }
      return { type: 'blackMarketSkip' };
    }
    case 'casino': {
      if (prof.usesStock && cash > 1500) return { type: 'casinoBet', mode: 'safe', amount: Math.min(100, CASINO_MAX_BET) };
      return { type: 'casinoSkip' };
    }
    case 'stock': {
      if (!prof.usesStock) return { type: 'stockDone' };
      const price = state.stock.price;
      if (me.shares > 0 && price > 140) return { type: 'stockSell', shares: me.shares };
      if (price < 110 && cash > 900) {
        const shares = Math.min(10, Math.floor((cash - 800) / price));
        if (shares >= 1) return { type: 'stockBuy', shares };
      }
      return { type: 'stockDone' };
    }
    case 'diceChoice': {
      let best = 0;
      let bestScore = -Infinity;
      pend.options.forEach((dice, idx) => {
        const score = landingScore(state, me, dice);
        if (score > bestScore) {
          bestScore = score;
          best = idx;
        }
      });
      return { type: 'chooseDice', index: best };
    }
    case 'reaction': {
      const ctx = pend.context;
      if (pend.card === 'insurance') return { type: 'reactionRespond', use: true };
      if (ctx.kind === 'rent') return { type: 'reactionRespond', use: ctx.amount >= (me.botLevel === 'easy' ? 150 : 60) };
      if (ctx.kind === 'tax') return { type: 'reactionRespond', use: ctx.amount >= 80 };
      return { type: 'reactionRespond', use: false };
    }
    case 'leaseBuyout': {
      const lease = state.leases.find((l) => l.id === pend.leaseId);
      if (!lease || lease.buyout === null) return { type: 'leaseBuyoutRespond', buy: false };
      const price = tileDef(lease.tile).price ?? 0;
      return { type: 'leaseBuyoutRespond', buy: cash - lease.buyout >= 150 && lease.buyout <= price * 1.5 };
    }
  }
}

function eventChoice(state: GameState, me: Player, eventId: string): number {
  const event = getEvent(eventId);
  const options = event.options ?? [];
  const cash = availableCash(state, me.id);
  // Options are written with the risky/expensive choice first and the safe choice last.
  let choice = options.length - 1;
  switch (eventId) {
    case 'customsBribe':
      choice = cash > 450 ? 0 : 1;
      break;
    case 'startupPitch':
      choice = cash > 600 ? 0 : 1;
      break;
    case 'cryptoMoon':
      choice = cash > 500 && me.botLevel !== 'easy' ? 0 : 1;
      break;
    case 'charityGala':
      choice = cash > 600 && me.cards.length < MAX_CARDS ? 0 : 1;
      break;
    case 'realEstateTip':
      choice = cash > 500 ? 0 : 1;
      break;
    case 'streetRace':
      choice = cash > 700 && me.botLevel !== 'easy' ? 0 : 1;
      break;
  }
  // Fall back to the safe option if the preferred one is not available.
  const opt = options[choice];
  if (opt?.available) {
    const fakeApi = { state, player: me } as unknown as Parameters<NonNullable<typeof opt.available>>[0];
    if (!opt.available(fakeApi)) choice = options.length - 1;
  }
  return choice;
}

function landingScore(state: GameState, me: Player, dice: [number, number]): number {
  const steps = Math.max(1, dice[0] + dice[1] + me.rollMods.nudge);
  const target = (me.position + steps) % BOARD_SIZE;
  const def = tileDef(target);
  let score = dice[0] === dice[1] ? 3 : 0;
  if (me.position + steps >= BOARD_SIZE) score += 10;
  if (isOwnable(target)) {
    const t = tileState(state, target);
    if (!t.owner) score += availableCash(state, me.id) >= (def.price ?? 0) ? (def.price ?? 0) / 10 + (completesGroup(state, me.id, target) ? 40 : 0) : 0;
    else if (rentCollector(state, target) === me.id || t.owner === me.id) score += 5;
    else score -= calcRent(state, target, dice[0] + dice[1]) / 10;
  } else if (def.type === 'tax') score -= (def.taxAmount ?? 0) / 10;
  else if (def.type === 'deported') score -= 40;
  else if (def.type === 'news') score += 2;
  return score;
}

function auctionMove(state: GameState, me: Player, prof: Profile): Action | null {
  const a = state.auction;
  if (!a || a.sellerId === me.id || a.highBidderId === me.id) return null;
  const next = a.highBidderId ? a.highBid + 10 : a.minBid;
  const value = Math.floor(tileValue(state, me.id, a.tile) * prof.auctionGreed);
  const cap = Math.min(value, me.cash - 100);
  if (next > cap) return null;
  return { type: 'bid', amount: next };
}

function shouldAcceptTrade(state: GameState, me: Player, trade: Trade): boolean {
  const them = trade.fromId;
  let receive = trade.offerCash;
  let give = trade.requestCash;
  for (const tile of trade.offerTiles) receive += tileValue(state, me.id, tile);
  for (const tile of trade.requestTiles) {
    // Never break up a region the bot fully owns.
    if (groupOf(tile).length > 1 && groupOf(tile).every((i) => tileState(state, i).owner === me.id)) return false;
    let v = tileValue(state, me.id, tile);
    if (completesGroup(state, them, tile)) v *= 1.5;
    give += v;
  }
  if (availableCash(state, me.id) - trade.requestCash < 100) return false;
  return receive >= give * 1.15 && receive > 0;
}

function shouldAcceptLease(state: GameState, me: Player, lease: Lease): boolean {
  const cash = availableCash(state, me.id);
  if (cash < lease.rent * 3) return false;
  const others = activePlayers(state).length - 1;
  const expected = calcRent(state, lease.tile, 7) * others * 0.025;
  if (expected >= lease.rent) return true;
  if (lease.buyout !== null) {
    const price = tileDef(lease.tile).price ?? 0;
    const total = lease.rent * lease.rounds + lease.buyout;
    return total <= price * 1.15 && cash > total * 0.6;
  }
  return false;
}

function cardMove(state: GameState, me: Player, prof: Profile): Action | null {
  if (!prof.usesCards || me.cards.length === 0) return null;
  if (state.turn.cardsPlayed.includes(me.id)) return null;
  const stage = state.turn.stage;
  const has = (type: CardType) => me.cards.find((c) => c.type === type);

  if (stage === 'preRoll' && me.jailed) {
    const lawyer = has('lawyer');
    if (lawyer) return { type: 'playCard', cardId: lawyer.id };
    return null;
  }

  // Double Rent on our best-earning property.
  const dr = has('doubleRent');
  if (dr) {
    let bestTile = -1;
    let bestRent = 0;
    state.tiles.forEach((_, i) => {
      if (!isOwnable(i) || rentCollector(state, i) !== me.id) return;
      const rent = calcRent(state, i, 7);
      if (rent > bestRent) {
        bestRent = rent;
        bestTile = i;
      }
    });
    if (bestTile >= 0 && bestRent >= 150) return { type: 'playCard', cardId: dr.id, target: { tile: bestTile } };
  }

  // Sabotage the tallest opponent building.
  const sab = has('sabotage');
  if (sab) {
    let target = -1;
    let level = 2;
    state.tiles.forEach((t, i) => {
      if (t.owner && t.owner !== me.id && t.level > level) {
        level = t.level;
        target = i;
      }
    });
    if (target >= 0) return { type: 'playCard', cardId: sab.id, target: { tile: target } };
  }

  // Steal from whoever holds the most cards.
  const steal = has('steal');
  if (steal) {
    const victim = activePlayers(state)
      .filter((p) => p.id !== me.id && p.cards.length > 0)
      .sort((a, b) => b.cards.length - a.cards.length)[0];
    if (victim && victim.cards.length >= 2) return { type: 'playCard', cardId: steal.id, target: { playerId: victim.id } };
  }

  if (stage === 'preRoll' && !me.jailed && !state.turn.luckyDice) {
    // Teleport to a property that completes a region, if we can afford it.
    const tp = has('teleport');
    if (tp) {
      const cash = availableCash(state, me.id);
      const target = state.tiles.findIndex((t, i) => isOwnable(i) && !t.owner && i !== me.position && completesGroup(state, me.id, i) && cash >= (tileDef(i).price ?? 0) + 100);
      if (target >= 0) return { type: 'playCard', cardId: tp.id, target: { tile: target } };
    }
    const ld = has('luckyDice');
    if (ld) return { type: 'playCard', cardId: ld.id };
  }
  return null;
}

function manageMove(state: GameState, me: Player, prof: Profile): Action | null {
  const cash = availableCash(state, me.id);
  // Lift mortgages on properties in regions we are close to completing.
  for (let i = 0; i < state.tiles.length; i++) {
    const t = state.tiles[i];
    if (!t || t.owner !== me.id || !t.mortgaged) continue;
    if (unmortgageBlocker(state, me.id, i) === null && cash - unmortgageCost(i) >= prof.buildReserve + 100) return { type: 'unmortgage', tile: i };
  }
  // Build evenly, most valuable regions first.
  const candidates: number[] = [];
  for (let i = 0; i < state.tiles.length; i++) {
    if (buildBlocker(state, me.id, i) === null && cash - buildCost(state, i) >= prof.buildReserve) candidates.push(i);
  }
  candidates.sort((a, b) => (tileDef(b).price ?? 0) - (tileDef(a).price ?? 0));
  const first = candidates[0];
  if (first !== undefined) return { type: 'build', tile: first };
  return null;
}

/** How the receiving side values a trade, mirroring shouldAcceptTrade. */
function tradeBalanceFor(state: GameState, receiverId: PlayerId, proposerId: PlayerId, getTiles: number[], giveTiles: number[]): { receive: number; give: number } {
  let receive = 0;
  let give = 0;
  for (const t of getTiles) receive += tileValue(state, receiverId, t);
  for (const t of giveTiles) {
    let v = tileValue(state, receiverId, t);
    if (completesGroup(state, proposerId, t)) v *= 1.5;
    give += v;
  }
  return { receive, give };
}

/**
 * Propose a trade that completes one of the bot's regions: buy the missing
 * tiles for cash, or swap a tile that completes a region for the other side.
 * Throttled so a bot proposes at most once every few rounds.
 */
function tradeProposal(state: GameState, me: Player, prof: Profile): Action | null {
  const players = activePlayers(state);
  const cooldown = players.length * (prof.usesCards ? 2 : 4);
  if (state.turnNumber - me.lastProposalTurn < cooldown) return null;
  if (state.trades.some((t) => t.fromId === me.id)) return null;
  const cash = availableCash(state, me.id);

  const seen = new Set<string>();
  for (let tile = 0; tile < state.tiles.length; tile++) {
    if (tileDef(tile).type !== 'country') continue;
    const group = groupOf(tile);
    const key = group.join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    const mine = group.filter((i) => tileState(state, i).owner === me.id);
    const missing = group.filter((i) => tileState(state, i).owner !== me.id);
    if (mine.length === 0 || missing.length === 0 || mine.length < missing.length) continue;
    const owners = new Set(missing.map((i) => tileState(state, i).owner));
    if (owners.size !== 1) continue;
    const ownerId = [...owners][0];
    if (!ownerId) continue;
    const owner = findPlayer(state, ownerId);
    if (!owner || owner.status !== 'active') continue;
    if (missing.some((i) => transferBlocker(state, ownerId, i) !== null)) continue;

    const { receive, give } = tradeBalanceFor(state, ownerId, me.id, [], missing);
    // Option A: pay cash.
    const cashNeeded = Math.ceil((give * 1.2 - receive) / 10) * 10;
    const missingPrice = missing.reduce((sum, i) => sum + (tileDef(i).price ?? 0), 0);
    if (cashNeeded <= missingPrice * 2 && cash - cashNeeded >= prof.buyReserve + 50) {
      return { type: 'proposeTrade', toId: ownerId, offerCash: cashNeeded, offerTiles: [], requestCash: 0, requestTiles: missing };
    }
    // Option B: swap a tile of ours that completes one of their regions, plus some cash.
    for (let t2 = 0; t2 < state.tiles.length; t2++) {
      if (tileState(state, t2).owner !== me.id || group.includes(t2)) continue;
      if (transferBlocker(state, me.id, t2) !== null) continue;
      if (!completesGroup(state, ownerId, t2)) continue;
      const bal = tradeBalanceFor(state, ownerId, me.id, [t2], missing);
      const extra = Math.max(0, Math.ceil((bal.give * 1.2 - bal.receive) / 10) * 10);
      if (cash - extra < prof.buyReserve) continue;
      return { type: 'proposeTrade', toId: ownerId, offerCash: extra, offerTiles: [t2], requestCash: 0, requestTiles: missing };
    }
  }
  // Option C: sell a lone tile to the player who needs it to complete a region.
  for (let tile = 0; tile < state.tiles.length; tile++) {
    if (tileState(state, tile).owner !== me.id || tileDef(tile).type !== 'country') continue;
    if (transferBlocker(state, me.id, tile) !== null) continue;
    if (ownedInGroup(state, me.id, tile) !== 1) continue;
    const buyer = players.find((p) => p.id !== me.id && completesGroup(state, p.id, tile));
    if (!buyer) continue;
    const price = tileDef(tile).price ?? 0;
    const ask = Math.ceil((price * 1.3) / 10) * 10;
    if (availableCash(state, buyer.id) - ask < 100) continue;
    return { type: 'proposeTrade', toId: buyer.id, offerCash: 0, offerTiles: [tile], requestCash: ask, requestTiles: [] };
  }
  return null;
}

function ghostMove(state: GameState, me: Player): Action | null {
  if (!me.ghost || state.round < me.ghost.readyRound) return null;
  const targets = activePlayers(state)
    .filter((p) => p.id !== me.ghost?.lastTargetId)
    .sort((a, b) => netWorth(state, b.id) - netWorth(state, a.id));
  const target = targets[0];
  if (!target) return null;
  // Haunt the target's best-earning property, if it earns anything.
  let bestTile = -1;
  let bestRent = 0;
  state.tiles.forEach((_, i) => {
    if (!isOwnable(i) || rentCollector(state, i) !== target.id) return;
    const rent = calcRent(state, i, 7);
    if (rent > bestRent) {
      bestRent = rent;
      bestTile = i;
    }
  });
  if (bestTile >= 0 && bestRent >= 50) return { type: 'ghostHaunt', tile: bestTile };
  if (!target.rollMods.curse) return { type: 'ghostCurse', playerId: target.id };
  if (Math.abs(target.rollMods.nudge - 1) <= 2) return { type: 'ghostNudge', playerId: target.id, dir: -1 };
  return null;
}

/** Whether a bot has something it wants to do right now (used by the server to schedule bots). */
export function botWantsToAct(state: GameState, botId: PlayerId): boolean {
  return botAction(state, botId) !== null;
}
