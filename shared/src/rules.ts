// Pure rule queries. Nothing in this file mutates the state.

import {
  AIRPORT_RENTS,
  AIRPORT_TILES,
  BANK_SELL_PERCENT,
  BOARD,
  DEMOLISH_REFUND_PERCENT,
  ENERGY_MULTIPLIERS,
  ENERGY_TILES,
  FINAL_ROUNDS_WARNING,
  LEASE_MIN_RENT_PERCENT,
  MAX_LEVEL,
  MORTGAGE_PERCENT,
  START_SALARY,
  UNMORTGAGE_PERCENT,
  groupOf,
  isOwnable,
  tileDef,
} from './board.js';
import type { CardType, Effect, GameState, Lease, Player, PlayerId, TileState } from './types.js';
import { CARDS } from './cards.js';

import { GameError } from './errors.js';

export { GameError };

export function findPlayer(state: GameState, id: PlayerId): Player | undefined {
  return state.players.find((p) => p.id === id);
}

export function getPlayer(state: GameState, id: PlayerId): Player {
  const p = findPlayer(state, id);
  if (!p) throw new GameError('Unknown player');
  return p;
}

export function isActive(p: Player | undefined): boolean {
  return !!p && p.status === 'active';
}

export function activePlayers(state: GameState): Player[] {
  return state.order.map((id) => getPlayer(state, id)).filter((p) => p.status === 'active');
}

export function tileState(state: GameState, index: number): TileState {
  const t = state.tiles[index];
  if (!t) throw new GameError('Unknown tile');
  return t;
}

export function getLease(state: GameState, leaseId: string | null | undefined): Lease | undefined {
  if (!leaseId) return undefined;
  return state.leases.find((l) => l.id === leaseId);
}

export function activeLeaseOnTile(state: GameState, index: number): Lease | undefined {
  const lease = getLease(state, tileState(state, index).leaseId);
  return lease && lease.status !== 'offered' ? lease : undefined;
}

/** The player who receives rent for a tile: the tenant if leased, else the owner. */
export function rentCollector(state: GameState, index: number): PlayerId | null {
  const t = tileState(state, index);
  if (!t.owner) return null;
  const lease = activeLeaseOnTile(state, index);
  return lease ? lease.tenantId : t.owner;
}

export function ownsWholeGroup(state: GameState, ownerId: PlayerId, index: number): boolean {
  return groupOf(index).every((i) => tileState(state, i).owner === ownerId);
}

/** "A", "A and B", "A, B and C". */
function listNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export function groupHasBuildings(state: GameState, index: number): boolean {
  return groupOf(index).some((i) => tileState(state, i).level > 0);
}

export function isEffectActive(state: GameState, e: Effect): boolean {
  if (e.expiresRound !== undefined && state.round >= e.expiresRound) return false;
  if (e.expiresTurn !== undefined && state.turnNumber >= e.expiresTurn) return false;
  return true;
}

export function activeEffects(state: GameState): Effect[] {
  return state.effects.filter((e) => isEffectActive(state, e));
}

function effectApplies(e: Effect, index: number): boolean {
  if (!e.scope) return false;
  const def = tileDef(index);
  switch (e.scope.kind) {
    case 'all':
      return isOwnable(index);
    case 'region':
      return def.type === 'country' && def.region === e.scope.region;
    case 'tile':
      return e.scope.tile === index;
    case 'tileType':
      return def.type === e.scope.tileType;
  }
}

export function rentMultiplier(state: GameState, index: number): number {
  let mult = 1;
  for (const e of activeEffects(state)) {
    if (e.kind === 'rentMult' && effectApplies(e, index)) mult *= e.mult ?? 1;
  }
  return mult;
}

/** Rent owed by someone landing on `index`, before cards like Shield. */
export function calcRent(state: GameState, index: number, diceTotal: number): number {
  const t = tileState(state, index);
  const def = tileDef(index);
  if (!t.owner || t.mortgaged) return 0;
  let rent = 0;
  if (def.type === 'country') {
    const rents = def.rents ?? [0];
    if (t.level > 0) rent = rents[t.level] ?? 0;
    else rent = (rents[0] ?? 0) * (ownsWholeGroup(state, t.owner, index) ? 2 : 1);
  } else if (def.type === 'airport') {
    const owned = AIRPORT_TILES.filter((i) => tileState(state, i).owner === t.owner).length;
    rent = AIRPORT_RENTS[Math.max(0, owned - 1)] ?? 0;
  } else if (def.type === 'energy') {
    const owned = ENERGY_TILES.filter((i) => tileState(state, i).owner === t.owner).length;
    rent = diceTotal * (ENERGY_MULTIPLIERS[Math.max(0, owned - 1)] ?? 0);
  }
  return Math.round(Math.round(rent * rentMultiplier(state, index) * 1000) / 1000);
}

export function salary(state: GameState): number {
  let mult = 1;
  for (const e of activeEffects(state)) if (e.kind === 'salaryMult') mult *= e.mult ?? 1;
  return Math.round(START_SALARY * mult);
}

export function taxesWaived(state: GameState): boolean {
  return activeEffects(state).some((e) => e.kind === 'taxWaive');
}

export function buildCost(state: GameState, index: number): number {
  const base = tileDef(index).houseCost ?? 0;
  let mult = 1;
  for (const e of activeEffects(state)) if (e.kind === 'buildCostMult') mult *= e.mult ?? 1;
  // Round away floating-point noise before taking the ceiling.
  return Math.ceil(Math.round(base * mult * 1000) / 1000);
}

/** Refund for demolishing one building (always based on the normal cost). */
export function demolishRefund(index: number): number {
  return Math.floor(((tileDef(index).houseCost ?? 0) * DEMOLISH_REFUND_PERCENT) / 100);
}

export function mortgageValue(index: number): number {
  return Math.floor(((tileDef(index).price ?? 0) * MORTGAGE_PERCENT) / 100);
}

export function unmortgageCost(index: number): number {
  return Math.ceil(((tileDef(index).price ?? 0) * UNMORTGAGE_PERCENT) / 100);
}

/** What the bank pays for a property. A mortgaged property is sold minus its mortgage. */
export function bankSellValue(state: GameState, index: number): number {
  const price = tileDef(index).price ?? 0;
  const value = Math.floor((price * BANK_SELL_PERCENT) / 100);
  return tileState(state, index).mortgaged ? value - mortgageValue(index) : value;
}

/** Minimum price when an owner auctions a property: its original price (minus the mortgage the buyer takes over). */
export function auctionFloor(state: GameState, index: number): number {
  const price = tileDef(index).price ?? 0;
  return tileState(state, index).mortgaged ? price - mortgageValue(index) : price;
}

export function leaseMinRent(index: number): number {
  return Math.max(1, Math.ceil(((tileDef(index).price ?? 0) * LEASE_MIN_RENT_PERCENT) / 100));
}

export function isTileInAuction(state: GameState, index: number): boolean {
  return state.auction?.tile === index;
}

export function hasLeaseOfferOnTile(state: GameState, index: number): boolean {
  return state.leases.some((l) => l.tile === index && l.status === 'offered');
}

/**
 * A lease (offered, active or awaiting the buy decision) with a buy option on any
 * country in the same region. A buy option can move a country out of its region,
 * so the region must stay free of buildings while one exists.
 */
export function buyOptionLeaseInGroup(state: GameState, index: number): Lease | undefined {
  const group = groupOf(index);
  return state.leases.find((l) => l.buyout !== null && group.includes(l.tile));
}

/** Why a lease on this property cannot include a buy option, or null if it can. */
export function leaseBuyOptionBlocker(state: GameState, index: number): string | null {
  if (groupHasBuildings(state, index)) return 'Demolish the buildings in this country before offering a buy option';
  return null;
}

/** Cash the player can spend: cash minus a bid they are currently leading an auction with. */
export function availableCash(state: GameState, playerId: PlayerId): number {
  const p = getPlayer(state, playerId);
  const committed = state.auction && state.auction.highBidderId === playerId ? state.auction.highBid : 0;
  return p.cash - committed;
}

// ---------------------------------------------------------------------------
// Property management checks. Each returns null when allowed, or a reason.
// ---------------------------------------------------------------------------

function ownedBy(state: GameState, playerId: PlayerId, index: number): string | null {
  if (!isOwnable(index)) return 'That tile cannot be owned';
  if (tileState(state, index).owner !== playerId) return 'You do not own that property';
  return null;
}

export function buildBlocker(state: GameState, playerId: PlayerId, index: number): string | null {
  const own = ownedBy(state, playerId, index);
  if (own) return own;
  if (tileDef(index).type !== 'country') return 'You can only build on countries';
  if (!ownsWholeGroup(state, playerId, index)) {
    const missing = groupOf(index).filter((i) => tileState(state, i).owner !== playerId).map((i) => tileDef(i).name);
    return `You need the whole country to build: you're missing ${listNames(missing)}`;
  }
  const group = groupOf(index);
  if (group.some((i) => tileState(state, i).mortgaged)) return 'Lift the mortgages in this country first';
  const t = tileState(state, index);
  if (t.leaseId) return 'You cannot build on a leased property';
  const optionLease = buyOptionLeaseInGroup(state, index);
  if (optionLease) {
    const leased = tileDef(optionLease.tile).name;
    return optionLease.status === 'offered'
      ? `Your lease offer on ${leased} has a buy option. Cancel it to build in this country`
      : `${leased} is leased with a buy option. You can build in this country once the lease ends`;
  }
  if (t.level >= MAX_LEVEL) return 'This property already has a hotel';
  const minLevel = Math.min(...group.map((i) => tileState(state, i).level));
  if (t.level > minLevel) return 'Build evenly: upgrade the other properties in this country first';
  if (availableCash(state, playerId) < buildCost(state, index)) return 'Not enough cash';
  return null;
}

export function demolishBlocker(state: GameState, playerId: PlayerId, index: number): string | null {
  const own = ownedBy(state, playerId, index);
  if (own) return own;
  const t = tileState(state, index);
  if (t.level <= 0) return 'There is nothing to demolish';
  if (t.leaseId) return 'You cannot demolish a leased property';
  const maxLevel = Math.max(...groupOf(index).map((i) => tileState(state, i).level));
  if (t.level < maxLevel) return 'Demolish evenly: remove buildings from the taller properties first';
  return null;
}

export function mortgageBlocker(state: GameState, playerId: PlayerId, index: number): string | null {
  const own = ownedBy(state, playerId, index);
  if (own) return own;
  const t = tileState(state, index);
  if (t.mortgaged) return 'Already mortgaged';
  if (t.leaseId) return 'You cannot mortgage a leased property';
  if (hasLeaseOfferOnTile(state, index)) return 'Cancel the lease offer on this property first';
  if (groupHasBuildings(state, index)) return 'Demolish the buildings in this country first';
  if (isTileInAuction(state, index)) return 'This property is being auctioned';
  return null;
}

export function unmortgageBlocker(state: GameState, playerId: PlayerId, index: number): string | null {
  const own = ownedBy(state, playerId, index);
  if (own) return own;
  if (!tileState(state, index).mortgaged) return 'Not mortgaged';
  if (isTileInAuction(state, index)) return 'This property is being auctioned';
  if (availableCash(state, playerId) < unmortgageCost(index)) return 'Not enough cash';
  return null;
}

/** Whether a property can change hands (sale to bank, auction, trade). */
export function transferBlocker(state: GameState, playerId: PlayerId, index: number): string | null {
  const own = ownedBy(state, playerId, index);
  if (own) return own;
  const t = tileState(state, index);
  if (t.leaseId) return 'You cannot sell a leased property';
  if (hasLeaseOfferOnTile(state, index)) return 'Cancel the lease offer on this property first';
  if (groupHasBuildings(state, index)) return 'Demolish the buildings in this country first';
  if (isTileInAuction(state, index)) return 'This property is being auctioned';
  return null;
}

export function leaseBlocker(state: GameState, playerId: PlayerId, index: number): string | null {
  const own = ownedBy(state, playerId, index);
  if (own) return own;
  const t = tileState(state, index);
  if (t.mortgaged) return 'You cannot lease a mortgaged property';
  if (t.leaseId) return 'This property is already leased';
  if (hasLeaseOfferOnTile(state, index)) return 'There is already a lease offer on this property';
  if (isTileInAuction(state, index)) return 'This property is being auctioned';
  return null;
}

// ---------------------------------------------------------------------------
// Valuation
// ---------------------------------------------------------------------------

/** Net worth used to decide the winner when the round limit is reached. */
export function netWorth(state: GameState, playerId: PlayerId): number {
  const p = getPlayer(state, playerId);
  if (p.status !== 'active') return 0;
  let total = p.cash + p.shares * state.stock.price;
  state.tiles.forEach((t, i) => {
    if (t.owner !== playerId) return;
    const def = tileDef(i);
    const price = def.price ?? 0;
    total += t.mortgaged ? price - mortgageValue(i) : price;
    total += t.level * (def.houseCost ?? 0);
  });
  return total;
}

/** The most cash a player could raise from the bank right now without trading. */
export function liquidationValue(state: GameState, playerId: PlayerId): number {
  const p = getPlayer(state, playerId);
  let total = p.cash + p.shares * state.stock.price;
  state.tiles.forEach((t, i) => {
    if (t.owner !== playerId) return;
    if (t.leaseId) return;
    total += t.level * demolishRefund(i);
    const price = tileDef(i).price ?? 0;
    const sell = Math.floor((price * BANK_SELL_PERCENT) / 100);
    total += t.mortgaged ? sell - mortgageValue(i) : sell;
  });
  return total;
}

export function propertiesOf(state: GameState, playerId: PlayerId): number[] {
  const out: number[] = [];
  state.tiles.forEach((t, i) => {
    if (t.owner === playerId) out.push(i);
  });
  return out;
}

export function isFinalRounds(state: GameState): boolean {
  return state.settings.maxRounds > 0 && state.round > state.settings.maxRounds - FINAL_ROUNDS_WARNING;
}

export function totalOwnableTiles(): number {
  return BOARD.filter((t) => isOwnable(t.index)).length;
}

/**
 * Whether a player could play this card right now (ignoring which target they pick).
 * Used by the UI to light up playable cards; the engine still checks everything.
 */
export function cardPlayableNow(state: GameState, playerId: PlayerId, card: CardType): boolean {
  const me = findPlayer(state, playerId);
  if (!me || !isActive(me) || CARDS[card].timing !== 'active') return false;
  if (state.phase !== 'playing' || state.turn.playerId !== playerId) return false;
  if (state.turn.cardsPlayed.includes(playerId) || state.auction) return false;
  const preRoll = state.turn.stage === 'preRoll';
  const pending = state.pending;
  switch (card) {
    case 'teleport':
      return preRoll && !me.jailed;
    case 'luckyDice':
      return preRoll && !me.jailed && !state.turn.luckyDice;
    case 'lawyer':
      return preRoll && me.jailed;
    case 'doubleRent':
      return !pending && BOARD.some((t) => isOwnable(t.index) && rentCollector(state, t.index) === playerId);
    case 'sabotage':
      return !pending && state.tiles.some((t, i) => tileDef(i).type === 'country' && !!t.owner && t.owner !== playerId && t.level > 0);
    case 'steal':
      // Client views hide other hands but keep a cardCount.
      return !pending && state.players.some((p) => p.id !== playerId && isActive(p) && ((p as { cardCount?: number }).cardCount ?? p.cards.length) > 0);
    case 'bargain':
      return pending?.kind === 'buy' && pending.playerId === playerId && availableCash(state, playerId) >= Math.floor((tileDef(pending.tile).price ?? 0) / 2);
    default:
      return false;
  }
}
