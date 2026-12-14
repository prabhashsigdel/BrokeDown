// Core type definitions for the BrokeDown game engine.
// The engine is pure and deterministic: all randomness comes from a seeded RNG
// stored inside the state, and all time comes from the `now` value the caller passes in.

export type PlayerId = string;

export type RegionId =
  | 'nepal'
  | 'thailand'
  | 'japan'
  | 'uk'
  | 'italy'
  | 'india'
  | 'brazil'
  | 'usa';

export type TileType =
  | 'start'
  | 'country'
  | 'airport'
  | 'energy'
  | 'tax'
  | 'news'
  | 'blackMarket'
  | 'casino'
  | 'stock'
  | 'detained'
  | 'summit'
  | 'deported';

export interface TileDef {
  index: number;
  type: TileType;
  name: string;
  /** ISO 3166-1 alpha-2 country code, for flags (country tiles only). */
  code?: string;
  region?: RegionId;
  /** Purchase price (ownable tiles only). */
  price?: number;
  /** Cost of one building level (country tiles only). */
  houseCost?: number;
  /** Rent by building level: [base, 1 house, 2, 3, 4, hotel] (country tiles only). */
  rents?: number[];
  /** Flat tax amount (tax tiles only). */
  taxAmount?: number;
}

export interface RegionDef {
  id: RegionId;
  name: string;
  color: string;
  tiles: number[];
}

export type CardType =
  | 'teleport'
  | 'doubleRent'
  | 'sabotage'
  | 'luckyDice'
  | 'lawyer'
  | 'steal'
  | 'bargain'
  | 'shield'
  | 'insurance'
  | 'taxHaven';

export interface CardInstance {
  id: string;
  type: CardType;
}

export type PlayerStatus = 'active' | 'ghost' | 'left';

export type BotLevel = 'easy' | 'normal';

export interface GhostState {
  /** The ghost may act once state.round >= readyRound. */
  readyRound: number;
  /** A ghost cannot target the same player twice in a row. */
  lastTargetId: PlayerId | null;
}

export interface RollModifiers {
  /** Added to the next movement total (ghost nudge). */
  nudge: number;
  /** The next roll is discarded and re-rolled (ghost curse). */
  curse: boolean;
}

export interface Player {
  id: PlayerId;
  name: string;
  color: string;
  isBot: boolean;
  botLevel: BotLevel | null;
  status: PlayerStatus;
  cash: number;
  position: number;
  jailed: boolean;
  /** Number of failed attempts to roll doubles while detained. */
  jailTurns: number;
  cards: CardInstance[];
  shares: number;
  connected: boolean;
  /** 1 for the first player to go bankrupt, 2 for the second, ... */
  bankruptOrder: number | null;
  ghost: GhostState | null;
  rollMods: RollModifiers;
  /** Turn number of this player's last trade or lease proposal (used to throttle bots). */
  lastProposalTurn: number;
  /** Set while a human player is disconnected; null when connected. */
  afk: AfkState | null;
}

export interface AfkState {
  /** True once the first (long) grace timer ran out and auto-play stepped in. */
  graceUsed: boolean;
  /** How many times the others have voted to add time during this disconnect. */
  extensions: number;
  /** Players who voted to add time to the current decision. */
  votes: PlayerId[];
}

export interface TileState {
  owner: PlayerId | null;
  /** 0 = no buildings, 1-4 = houses, 5 = hotel. */
  level: number;
  mortgaged: boolean;
  /** Id of the active lease on this tile, if any. */
  leaseId: string | null;
}

export type RentScope =
  | { kind: 'all' }
  | { kind: 'region'; region: RegionId }
  | { kind: 'tile'; tile: number }
  | { kind: 'tileType'; tileType: 'country' | 'airport' | 'energy' };

export type EffectKind = 'rentMult' | 'salaryMult' | 'buildCostMult' | 'taxWaive';

export interface Effect {
  id: string;
  kind: EffectKind;
  /** Short label shown in the UI, e.g. "Tourism boom: Japan". */
  label: string;
  scope?: RentScope;
  mult?: number;
  /** Active while state.round < expiresRound. */
  expiresRound?: number;
  /** Removed at the start of this player's next turn. */
  untilTurnOf?: PlayerId;
  /** Removed once state.turnNumber >= expiresTurn. */
  expiresTurn?: number;
}

export interface Lease {
  id: string;
  tile: number;
  ownerId: PlayerId;
  tenantId: PlayerId;
  rent: number;
  rounds: number;
  /** null = no buy option. */
  buyout: number | null;
  /** buyoutPending: all payments made, waiting for the tenant to decide on the buy option. */
  status: 'offered' | 'active' | 'buyoutPending';
  paymentsMade: number;
  createdAt: number;
}

export interface Trade {
  id: string;
  fromId: PlayerId;
  toId: PlayerId;
  offerCash: number;
  offerTiles: number[];
  requestCash: number;
  requestTiles: number[];
  createdAt: number;
}

export interface Auction {
  id: string;
  tile: number;
  /** null = the bank is selling (an unbought property). */
  sellerId: PlayerId | null;
  minBid: number;
  highBid: number;
  highBidderId: PlayerId | null;
  endsAt: number;
}

export type Creditor = PlayerId | 'bank';

export interface Debt {
  id: string;
  debtorId: PlayerId;
  creditor: Creditor;
  amount: number;
  reason: string;
  /** If this debt is a lease payment, the lease ends when the debt is created. */
  leaseId?: string;
}

export type ReactionContext =
  | { kind: 'rent'; payerId: PlayerId; collectorId: PlayerId; amount: number; tile: number }
  | { kind: 'tax'; payerId: PlayerId; amount: number; reason: string }
  | { kind: 'destroy'; tile: number; byPlayerId: PlayerId | null; reason: string };

export interface BlackMarketOffer {
  type: CardType;
  price: number;
}

export type CasinoMode = 'safe' | 'flip' | 'longshot';

export type Pending =
  | { id: string; kind: 'buy'; playerId: PlayerId; tile: number }
  | { id: string; kind: 'eventChoice'; playerId: PlayerId; eventId: string }
  | { id: string; kind: 'blackMarket'; playerId: PlayerId; offers: BlackMarketOffer[] }
  | { id: string; kind: 'casino'; playerId: PlayerId }
  | { id: string; kind: 'stock'; playerId: PlayerId }
  | { id: string; kind: 'diceChoice'; playerId: PlayerId; options: [number, number][] }
  | { id: string; kind: 'reaction'; playerId: PlayerId; card: 'shield' | 'insurance' | 'taxHaven'; context: ReactionContext }
  | { id: string; kind: 'leaseBuyout'; playerId: PlayerId; leaseId: string };

export type TurnStage = 'preRoll' | 'resolving' | 'postRoll';

export interface TurnState {
  playerId: PlayerId;
  stage: TurnStage;
  doublesCount: number;
  lastDice: [number, number] | null;
  /** Lucky Dice card played this turn: the next roll offers two results to choose from. */
  luckyDice: boolean;
  /** Players who have played an ability card during this turn (max one each). */
  cardsPlayed: PlayerId[];
  /** Players who have started an auction of their own property during this turn. */
  auctionsStarted: PlayerId[];
  /** True once the movement of this turn was a teleport (no doubles re-roll). */
  teleported: boolean;
  /** The last roll was doubles, so the player rolls again once the tile is resolved. */
  extraRoll: boolean;
}

export interface GameSettings {
  startingCash: number;
  /** 0 = unlimited. */
  maxRounds: number;
  /** Auction unbought properties when the lander declines. */
  auctions: boolean;
  /** Seconds per decision, 0 = off. Disconnected players always get a short timer. */
  turnTimer: number;
}

export interface LogEntry {
  id: number;
  round: number;
  text: string;
  kind: 'info' | 'money' | 'move' | 'event' | 'card' | 'ghost' | 'trade' | 'auction' | 'danger' | 'system';
}

export interface NewsFlash {
  eventId: string;
  title: string;
  text: string;
  playerId: PlayerId;
  round: number;
  serial: number;
}

/** The last ability card someone played, shown big on the board for everyone. */
export interface CardFlash {
  card: CardType;
  playerId: PlayerId;
  text: string;
  serial: number;
}

export interface Deadline {
  at: number;
  playerId: PlayerId;
  key: string;
}

export interface StockState {
  price: number;
  history: number[];
  /** A scheduled crash (tech bubble): applied at the end of this round. */
  crashRound: number | null;
}

export interface Standing {
  playerId: PlayerId;
  netWorth: number;
  rank: number;
}

export interface GameState {
  id: string;
  version: number;
  settings: GameSettings;
  phase: 'playing' | 'ended';
  players: Player[];
  /** Turn order of player ids. */
  order: PlayerId[];
  round: number;
  turnNumber: number;
  turn: TurnState;
  tiles: TileState[];
  leases: Lease[];
  trades: Trade[];
  auction: Auction | null;
  debts: Debt[];
  pending: Pending | null;
  effects: Effect[];
  stock: StockState;
  eventDeck: string[];
  news: NewsFlash | null;
  cardFlash: CardFlash | null;
  log: LogEntry[];
  deadline: Deadline | null;
  winnerId: PlayerId | null;
  endReason: 'rounds' | 'lastStanding' | null;
  standings: Standing[] | null;
  bankruptCount: number;
  nextId: number;
  logSerial: number;
  rng: number;
}

export interface NewPlayer {
  id: PlayerId;
  name: string;
  color: string;
  isBot: boolean;
  botLevel?: BotLevel;
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export interface TradeOffer {
  toId: PlayerId;
  offerCash: number;
  offerTiles: number[];
  requestCash: number;
  requestTiles: number[];
}

export interface CardTarget {
  tile?: number;
  playerId?: PlayerId;
}

export type Action =
  | { type: 'roll' }
  | { type: 'payJailFine' }
  | { type: 'buy' }
  | { type: 'declineBuy' }
  | { type: 'endTurn' }
  | { type: 'chooseEventOption'; option: number }
  | { type: 'blackMarketBuy'; index: number }
  | { type: 'blackMarketSkip' }
  | { type: 'casinoBet'; mode: CasinoMode; amount: number }
  | { type: 'casinoSkip' }
  | { type: 'stockBuy'; shares: number }
  | { type: 'stockSell'; shares: number }
  | { type: 'stockDone' }
  | { type: 'chooseDice'; index: number }
  | { type: 'reactionRespond'; use: boolean }
  | { type: 'leaseBuyoutRespond'; buy: boolean }
  | { type: 'build'; tile: number }
  | { type: 'demolish'; tile: number }
  | { type: 'mortgage'; tile: number }
  | { type: 'unmortgage'; tile: number }
  | { type: 'sellToBank'; tile: number }
  | { type: 'startAuction'; tile: number; minPrice: number }
  | { type: 'bid'; amount: number }
  | ({ type: 'proposeTrade' } & TradeOffer)
  | { type: 'respondTrade'; tradeId: string; accept: boolean }
  | { type: 'cancelTrade'; tradeId: string }
  | { type: 'proposeLease'; toId: PlayerId; tile: number; rent: number; rounds: number; buyout: number | null }
  | { type: 'respondLease'; leaseId: string; accept: boolean }
  | { type: 'cancelLeaseOffer'; leaseId: string }
  | { type: 'terminateLease'; leaseId: string }
  | { type: 'playCard'; cardId: string; target?: CardTarget }
  | { type: 'ghostHaunt'; tile: number }
  | { type: 'ghostNudge'; playerId: PlayerId; dir: 1 | -1 }
  | { type: 'ghostCurse'; playerId: PlayerId }
  /** Vote to give a disconnected player more time on their current decision. */
  | { type: 'voteAfkTime' }
  | { type: 'declareBankruptcy' };

/** Actions only the server may issue on behalf of a player. */
export type SystemAction =
  | { type: 'setConnected'; playerId: PlayerId; connected: boolean }
  | { type: 'leave'; playerId: PlayerId };

export type ActionResult =
  | { ok: true; state: GameState }
  | { ok: false; error: string };
