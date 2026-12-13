import { GameError } from './errors.js';
import type { RegionDef, RegionId, TileDef } from './types.js';

/** Round to the nearest multiple of `step`. */
function roundTo(value: number, step: number): number {
  return Math.round(value / step) * step;
}

/**
 * Rent table for a country with the given price:
 * [base, 1 house, 2 houses, 3 houses, 4 houses, hotel].
 *
 * Tuned with bot simulations (see shared/test/simulation.test.ts) so that a
 * 20-round, 4-player game regularly produces debt crises and some bankruptcies,
 * and an unlimited game ends in roughly 40-60 rounds. Last check, 300 games:
 * bankruptcy in 23%, debt crisis in 69%, unlimited games median 48 rounds.
 */
export function rentTable(price: number): number[] {
  const base = Math.max(2, Math.round(price * 0.12));
  const h1 = roundTo(price * 0.8, 5);
  const h2 = roundTo(h1 * 3, 5);
  // The top of the curve is kept flatter than the early houses, so one hotel landing
  // hurts without ending a game on its own (USA hotel: $2,910 on $1,500 starting cash).
  const h3 = roundTo(h2 * 2.2, 5);
  const h4 = roundTo(h3 * 1.2, 5);
  const hotel = roundTo(h4 * 1.15, 10);
  return [base, h1, h2, h3, h4, hotel];
}

function country(index: number, name: string, code: string, region: RegionId, price: number, houseCost: number): TileDef {
  return { index, type: 'country', name, code, region, price, houseCost, rents: rentTable(price) };
}

export const AIRPORT_PRICE = 200;
export const AIRPORT_RENTS = [25, 50, 100, 200] as const;
export const ENERGY_PRICE = 150;
/** Dice total multiplier when the owner holds one / both energy companies. */
export const ENERGY_MULTIPLIERS = [5, 12] as const;

export const BOARD: TileDef[] = [
  { index: 0, type: 'start', name: 'Start' },
  country(1, 'Nepal', 'np', 'southAsia', 60, 50),
  { index: 2, type: 'news', name: 'World News' },
  country(3, 'India', 'in', 'southAsia', 70, 50),
  { index: 4, type: 'tax', name: 'Income Tax', taxAmount: 150 },
  { index: 5, type: 'airport', name: 'Equator Airport', price: AIRPORT_PRICE },
  country(6, 'Indonesia', 'id', 'southeastAsia', 180, 100),
  { index: 7, type: 'blackMarket', name: 'Black Market' },
  country(8, 'Thailand', 'th', 'southeastAsia', 190, 100),
  country(9, 'Vietnam', 'vn', 'southeastAsia', 210, 100),
  { index: 10, type: 'detained', name: 'Detained' },
  country(11, 'South Korea', 'kr', 'eastAsia', 260, 150),
  { index: 12, type: 'energy', name: 'Solar Farm', price: ENERGY_PRICE },
  country(13, 'Japan', 'jp', 'eastAsia', 270, 150),
  country(14, 'China', 'cn', 'eastAsia', 290, 150),
  { index: 15, type: 'airport', name: 'Silk Road Airport', price: AIRPORT_PRICE },
  country(16, 'Denmark', 'dk', 'nordics', 300, 200),
  { index: 17, type: 'news', name: 'World News' },
  country(18, 'Sweden', 'se', 'nordics', 310, 200),
  country(19, 'Norway', 'no', 'nordics', 330, 200),
  { index: 20, type: 'summit', name: 'World Summit' },
  country(21, 'Greece', 'gr', 'mediterranean', 220, 150),
  { index: 22, type: 'casino', name: 'Casino' },
  country(23, 'Spain', 'es', 'mediterranean', 230, 150),
  country(24, 'Italy', 'it', 'mediterranean', 250, 150),
  { index: 25, type: 'airport', name: 'Polar Airport', price: AIRPORT_PRICE },
  country(26, 'Ethiopia', 'et', 'eastAfrica', 100, 50),
  country(27, 'Tanzania', 'tz', 'eastAfrica', 110, 50),
  { index: 28, type: 'energy', name: 'Oil Rig', price: ENERGY_PRICE },
  country(29, 'Kenya', 'ke', 'eastAfrica', 120, 50),
  { index: 30, type: 'deported', name: 'Deported' },
  country(31, 'Peru', 'pe', 'andes', 140, 100),
  country(32, 'Colombia', 'co', 'andes', 150, 100),
  { index: 33, type: 'stock', name: 'Stock Exchange' },
  country(34, 'Chile', 'cl', 'andes', 170, 100),
  { index: 35, type: 'airport', name: 'Atlantic Airport', price: AIRPORT_PRICE },
  { index: 36, type: 'news', name: 'World News' },
  country(37, 'Canada', 'ca', 'northAmerica', 360, 200),
  { index: 38, type: 'tax', name: 'Luxury Tax', taxAmount: 100 },
  country(39, 'USA', 'us', 'northAmerica', 400, 200),
];

export const BOARD_SIZE = BOARD.length;
export const START_INDEX = 0;
export const DETAINED_INDEX = 10;
export const DEPORTED_INDEX = 30;

export const REGIONS: Record<RegionId, RegionDef> = {
  southAsia: { id: 'southAsia', name: 'South Asia', color: '#d6489b', tiles: [1, 3] },
  southeastAsia: { id: 'southeastAsia', name: 'Southeast Asia', color: '#f28c28', tiles: [6, 8, 9] },
  eastAsia: { id: 'eastAsia', name: 'East Asia', color: '#33a852', tiles: [11, 13, 14] },
  nordics: { id: 'nordics', name: 'Nordics', color: '#e8c234', tiles: [16, 18, 19] },
  mediterranean: { id: 'mediterranean', name: 'Mediterranean', color: '#e04545', tiles: [21, 23, 24] },
  eastAfrica: { id: 'eastAfrica', name: 'East Africa', color: '#3fb5c9', tiles: [26, 27, 29] },
  andes: { id: 'andes', name: 'Andes', color: '#8d5a3b', tiles: [31, 32, 34] },
  northAmerica: { id: 'northAmerica', name: 'North America', color: '#3a63d6', tiles: [37, 39] },
};

export const REGION_IDS = Object.keys(REGIONS) as RegionId[];

export const AIRPORT_TILES = BOARD.filter((t) => t.type === 'airport').map((t) => t.index);
export const ENERGY_TILES = BOARD.filter((t) => t.type === 'energy').map((t) => t.index);
export const COUNTRY_TILES = BOARD.filter((t) => t.type === 'country').map((t) => t.index);

export function tileDef(index: number): TileDef {
  const t = BOARD[index];
  if (!t) throw new GameError('Invalid tile');
  return t;
}

export function isOwnable(index: number): boolean {
  const t = BOARD[index];
  return !!t && (t.type === 'country' || t.type === 'airport' || t.type === 'energy');
}

/** All tiles that belong to the same group as `index` (region, airports, or energy). */
export function groupOf(index: number): number[] {
  const t = tileDef(index);
  if (t.type === 'country' && t.region) return REGIONS[t.region].tiles;
  if (t.type === 'airport') return AIRPORT_TILES;
  if (t.type === 'energy') return ENERGY_TILES;
  return [index];
}

// ---------------------------------------------------------------------------
// Economy constants
// ---------------------------------------------------------------------------

export const START_SALARY = 200;
export const JAIL_FINE = 50;
export const MAX_JAIL_ATTEMPTS = 3;
export const MAX_LEVEL = 5;
export const MAX_CARDS = 3;
// Rates are whole percentages so all money math stays in integers
// (0.55 * 100 is 55.00000000000001 in floating point).
/** Percent of the price the bank lends when you mortgage. */
export const MORTGAGE_PERCENT = 50;
/** Percent of the price you pay to lift a mortgage (mortgage + 10% interest). */
export const UNMORTGAGE_PERCENT = 55;
/** Percent of the price the bank pays when you sell a property back to it. */
export const BANK_SELL_PERCENT = 60;
/** Percent of the building cost refunded when you demolish a building. */
export const DEMOLISH_REFUND_PERCENT = 60;
/** Minimum lease rent per round as a percent of the property price. */
export const LEASE_MIN_RENT_PERCENT = 10;
export const LEASE_MIN_ROUNDS = 3;
export const LEASE_MAX_ROUNDS = 10;
/** Penalty for ending a lease early, in multiples of the per-round rent. */
export const LEASE_TERMINATION_MULT = 2;
export const AUCTION_DURATION_MS = 10_000;
export const AUCTION_EXTEND_MS = 5_000;
export const AUCTION_MIN_INCREMENT = 10;
export const BANK_AUCTION_MIN_BID = 10;
export const CASINO_MAX_BET = 300;
export const STOCK_START_PRICE = 100;
export const STOCK_MIN_PRICE = 20;
export const STOCK_MAX_PRICE = 500;
export const MAX_PENDING_TRADES_PER_PLAYER = 3;
export const REACTION_TIMEOUT_MS = 12_000;
export const DISCONNECTED_TIMEOUT_MS = 20_000;
/** A player who drops out gets this long on their first decision before safe auto-play starts. */
export const AFK_GRACE_MS = 60_000;
/** Time added when the other players vote to wait longer for someone who dropped out. */
export const AFK_EXTENSION_MS = 90_000;
/** Votes can add time at most this many times per disconnect. */
export const AFK_MAX_EXTENSIONS = 2;
export const BOT_SAFETY_TIMEOUT_MS = 15_000;
export const FINAL_ROUNDS_WARNING = 3;
export const GHOST_COOLDOWN_ROUNDS = 2;
export const LOG_LIMIT = 200;
