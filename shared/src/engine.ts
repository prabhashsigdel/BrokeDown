// The BrokeDown game engine.
//
// Every entry point (applyAction, applySystemAction, tick) works on a deep copy
// of the state, mutates the copy, and returns it. If a rule check fails the copy
// is thrown away, so a rejected action can never leave a half-applied state.

import {
  AUCTION_DURATION_MS,
  AUCTION_EXTEND_MS,
  AUCTION_MIN_INCREMENT,
  BANK_AUCTION_MIN_BID,
  BOARD,
  BOARD_SIZE,
  BOT_SAFETY_TIMEOUT_MS,
  CASINO_MAX_BET,
  DETAINED_INDEX,
  AFK_EXTENSION_MS,
  AFK_GRACE_MS,
  AFK_MAX_EXTENSIONS,
  DISCONNECTED_TIMEOUT_MS,
  GHOST_COOLDOWN_ROUNDS,
  JAIL_FINE,
  LEASE_MAX_ROUNDS,
  LEASE_MIN_ROUNDS,
  LEASE_TERMINATION_MULT,
  LOG_LIMIT,
  MAX_CARDS,
  MAX_JAIL_ATTEMPTS,
  MAX_PENDING_TRADES_PER_PLAYER,
  REACTION_TIMEOUT_MS,
  STOCK_MAX_PRICE,
  STOCK_MIN_PRICE,
  STOCK_START_PRICE,
  isOwnable,
  tileDef,
} from './board.js';
import { CARDS, CARD_TYPES } from './cards.js';
import { EVENTS, getEvent, type EventApi } from './events.js';
import { nextRandom, pick, pickWeighted, randInt, rollDie, shuffle } from './rng.js';
import {
  GameError,
  activePlayers,
  auctionFloor,
  availableCash,
  bankSellValue,
  buildBlocker,
  buildCost,
  calcRent,
  demolishBlocker,
  demolishRefund,
  findPlayer,
  getLease,
  getPlayer,
  isActive,
  leaseBlocker,
  leaseBuyOptionBlocker,
  leaseMinRent,
  mortgageBlocker,
  mortgageValue,
  netWorth,
  rentCollector,
  salary,
  taxesWaived,
  tileState,
  transferBlocker,
  unmortgageBlocker,
  unmortgageCost,
} from './rules.js';
import type {
  Action,
  ActionResult,
  CardType,
  CasinoMode,
  Creditor,
  Debt,
  Effect,
  GameSettings,
  GameState,
  Lease,
  LogEntry,
  NewPlayer,
  Pending,
  Player,
  PlayerId,
  ReactionContext,
  SystemAction,
  Trade,
  TurnState,
} from './types.js';

/** Internal context passed through every engine function. */
interface Ctx {
  s: GameState;
  now: number;
}

export const DEFAULT_SETTINGS: GameSettings = {
  startingCash: 1500,
  maxRounds: 20,
  auctions: true,
  turnTimer: 0,
};

const money = (n: number) => `$${n.toLocaleString('en-US')}`;

function fail(message: string): never {
  throw new GameError(message);
}

function isInt(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n);
}

function newId(g: Ctx, prefix: string): string {
  g.s.nextId += 1;
  return `${prefix}${g.s.nextId}`;
}

function log(g: Ctx, text: string, kind: LogEntry['kind'] = 'info'): void {
  g.s.logSerial += 1;
  g.s.log.push({ id: g.s.logSerial, round: g.s.round, text, kind });
  if (g.s.log.length > LOG_LIMIT) g.s.log.splice(0, g.s.log.length - LOG_LIMIT);
}

function name(g: Ctx, id: PlayerId | null | undefined): string {
  if (!id) return 'the bank';
  return findPlayer(g.s, id)?.name ?? 'someone';
}

function freshTurn(playerId: PlayerId): TurnState {
  return {
    playerId,
    stage: 'preRoll',
    doublesCount: 0,
    lastDice: null,
    luckyDice: false,
    cardsPlayed: [],
    auctionsStarted: [],
    teleported: false,
    extraRoll: false,
  };
}

// ===========================================================================
// Game creation
// ===========================================================================

export interface CreateGameOptions {
  id: string;
  players: NewPlayer[];
  settings?: Partial<GameSettings>;
  seed: number;
  now: number;
}

export function createGame(opts: CreateGameOptions): GameState {
  if (opts.players.length < 2) throw new GameError('At least 2 players are needed');
  if (opts.players.length > 6) throw new GameError('At most 6 players can play');
  const ids = new Set(opts.players.map((p) => p.id));
  if (ids.size !== opts.players.length) throw new GameError('Duplicate player ids');
  const settings: GameSettings = { ...DEFAULT_SETTINGS, ...opts.settings };

  const s: GameState = {
    id: opts.id,
    version: 1,
    settings,
    phase: 'playing',
    players: [],
    order: [],
    round: 1,
    turnNumber: 1,
    turn: freshTurn(''),
    tiles: BOARD.map(() => ({ owner: null, level: 0, mortgaged: false, leaseId: null })),
    leases: [],
    trades: [],
    auction: null,
    debts: [],
    pending: null,
    effects: [],
    stock: { price: STOCK_START_PRICE, history: [STOCK_START_PRICE], crashRound: null },
    eventDeck: [],
    news: null,
    cardFlash: null,
    log: [],
    deadline: null,
    winnerId: null,
    endReason: null,
    standings: null,
    bankruptCount: 0,
    nextId: 0,
    logSerial: 0,
    rng: opts.seed >>> 0,
  };
  const g: Ctx = { s, now: opts.now };

  s.players = opts.players.map((np) => ({
    id: np.id,
    name: np.name,
    color: np.color,
    isBot: np.isBot,
    botLevel: np.isBot ? np.botLevel ?? 'normal' : null,
    status: 'active',
    cash: settings.startingCash,
    position: 0,
    jailed: false,
    jailTurns: 0,
    cards: [],
    shares: 0,
    connected: true,
    bankruptOrder: null,
    ghost: null,
    rollMods: { nudge: 0, curse: false },
    lastProposalTurn: -1000,
    afk: null,
  }));
  s.order = shuffle(s, s.players.map((p) => p.id));
  s.eventDeck = shuffle(s, EVENTS.map((e) => e.id));
  for (const p of s.players) giveRandomCard(g, p);
  const first = s.order[0] as PlayerId;
  s.turn = freshTurn(first);
  log(g, `Game started. ${name(g, first)} goes first.`, 'system');
  refreshDeadline(g);
  return s;
}

// ===========================================================================
// Public entry points
// ===========================================================================

function run(state: GameState, now: number, fn: (g: Ctx) => void): ActionResult {
  const g: Ctx = { s: structuredClone(state), now };
  try {
    fn(g);
    settle(g);
    g.s.version += 1;
    return { ok: true, state: g.s };
  } catch (err) {
    if (err instanceof GameError) return { ok: false, error: err.message };
    throw err;
  }
}

export function applyAction(state: GameState, actorId: PlayerId, action: Action, now: number): ActionResult {
  return run(state, now, (g) => {
    if (g.s.phase !== 'playing') fail('The game is over');
    const actor = findPlayer(g.s, actorId);
    if (!actor) fail('You are not in this game');
    dispatch(g, actor, action);
  });
}

export function applySystemAction(state: GameState, action: SystemAction, now: number): ActionResult {
  return run(state, now, (g) => {
    const p = getPlayer(g.s, action.playerId);
    switch (action.type) {
      case 'setConnected':
        if (!action.connected && p.connected && !p.isBot) p.afk = { graceUsed: false, extensions: 0, votes: [] };
        if (action.connected) p.afk = null;
        p.connected = action.connected;
        break;
      case 'leave':
        if (p.status === 'left') fail('Already left');
        log(g, `${p.name} left the game.`, 'danger');
        if (g.s.phase === 'playing' && p.status === 'active') forfeit(g, p);
        p.status = 'left';
        p.ghost = null;
        p.connected = false;
        break;
    }
  });
}

/**
 * Advance time: finish auctions whose timer ran out and auto-play for players
 * whose decision timer expired. Returns the same object if nothing changed.
 */
export function tick(state: GameState, now: number): GameState {
  if (state.phase !== 'playing') return state;
  const auctionDue = state.auction && now >= state.auction.endsAt;
  const deadlineDue = state.deadline && now >= state.deadline.at;
  if (!auctionDue && !deadlineDue) return state;
  const result = run(state, now, (g) => {
    for (let i = 0; i < 300 && g.s.phase === 'playing'; i++) {
      if (g.s.auction && g.now >= g.s.auction.endsAt) {
        finishAuction(g);
        settle(g);
        continue;
      }
      const dl = g.s.deadline;
      if (dl && g.now >= dl.at) {
        const before = g.s.version;
        const beforeLog = g.s.logSerial;
        // The long first wait for someone who dropped out is used up once auto-play steps in.
        const afkPlayer = findPlayer(g.s, dl.playerId);
        if (afkPlayer?.afk && !afkPlayer.connected) afkPlayer.afk.graceUsed = true;
        autoPlay(g, dl.playerId);
        settle(g);
        // If auto-play could not make progress, drop the deadline instead of spinning.
        const after = g.s.deadline;
        if (after && after.key === dl.key && after.at === dl.at && g.s.logSerial === beforeLog && g.s.version === before) {
          g.s.deadline = null;
        }
        continue;
      }
      break;
    }
  });
  return result.ok ? result.state : state;
}

/** The next time `tick` needs to be called, or null. */
export function nextWakeTime(state: GameState): number | null {
  if (state.phase !== 'playing') return null;
  const times: number[] = [];
  if (state.auction) times.push(state.auction.endsAt);
  if (state.deadline) times.push(state.deadline.at);
  return times.length ? Math.min(...times) : null;
}

// ===========================================================================
// Dispatch
// ===========================================================================

function dispatch(g: Ctx, actor: Player, action: Action): void {
  // Ghost actions are the only thing a ghost can do.
  if (action.type === 'ghostHaunt' || action.type === 'ghostNudge' || action.type === 'ghostCurse') {
    ghostAction(g, actor, action);
    return;
  }
  // Ghosts are still at the table, so they can vote to wait for someone too.
  if (action.type === 'voteAfkTime') {
    voteAfkTime(g, actor);
    return;
  }
  if (actor.status !== 'active') fail('You are no longer playing');

  switch (action.type) {
    case 'roll':
      return doRoll(g, actor);
    case 'payJailFine':
      return payJailFine(g, actor);
    case 'buy':
      return buyPending(g, actor);
    case 'declineBuy':
      return declineBuy(g, actor);
    case 'endTurn':
      return endTurn(g, actor);
    case 'chooseEventOption':
      return chooseEventOption(g, actor, action.option);
    case 'blackMarketBuy':
      return blackMarketBuy(g, actor, action.index);
    case 'blackMarketSkip':
      return closePending(g, actor, 'blackMarket');
    case 'casinoBet':
      return casinoBet(g, actor, action.mode, action.amount);
    case 'casinoSkip':
      return closePending(g, actor, 'casino');
    case 'stockBuy':
      return stockBuy(g, actor, action.shares);
    case 'stockSell':
      return stockSell(g, actor, action.shares);
    case 'stockDone':
      return closePending(g, actor, 'stock');
    case 'chooseDice':
      return chooseDice(g, actor, action.index);
    case 'reactionRespond': {
      const pend = g.s.pending;
      const card = pend?.kind === 'reaction' && pend.playerId === actor.id ? pend.card : null;
      reactionRespond(g, actor, action.use);
      if (card && action.use) flashCard(g, actor, card);
      return;
    }
    case 'leaseBuyoutRespond':
      return leaseBuyoutRespond(g, actor, action.buy);
    case 'build':
      return build(g, actor, action.tile);
    case 'demolish':
      return demolish(g, actor, action.tile);
    case 'mortgage':
      return mortgage(g, actor, action.tile);
    case 'unmortgage':
      return unmortgage(g, actor, action.tile);
    case 'sellToBank':
      return sellToBank(g, actor, action.tile);
    case 'startAuction':
      return startPlayerAuction(g, actor, action.tile, action.minPrice);
    case 'bid':
      return bid(g, actor, action.amount);
    case 'proposeTrade':
      return proposeTrade(g, actor, action);
    case 'respondTrade':
      return respondTrade(g, actor, action.tradeId, action.accept);
    case 'cancelTrade':
      return cancelTrade(g, actor, action.tradeId);
    case 'proposeLease':
      return proposeLease(g, actor, action.toId, action.tile, action.rent, action.rounds, action.buyout);
    case 'respondLease':
      return respondLease(g, actor, action.leaseId, action.accept);
    case 'cancelLeaseOffer':
      return cancelLeaseOffer(g, actor, action.leaseId);
    case 'terminateLease':
      return terminateLease(g, actor, action.leaseId);
    case 'playCard': {
      const type = actor.cards.find((c) => c.id === action.cardId)?.type;
      playCard(g, actor, action.cardId, action.target);
      if (type) flashCard(g, actor, type);
      return;
    }
    case 'declareBankruptcy':
      return declareBankruptcy(g, actor);
    default: {
      const unknown: never = action;
      void unknown;
      fail('Unknown action');
    }
  }
}

// ===========================================================================
// Settle: run after every action / tick step
// ===========================================================================

function settle(g: Ctx): void {
  for (let guard = 0; guard < 50 && g.s.phase === 'playing'; guard++) {
    let changed = false;

    // Pay off any debt the debtor can now afford.
    for (const debt of g.s.debts.slice()) {
      const debtor = findPlayer(g.s, debt.debtorId);
      if (!debtor || debtor.status !== 'active') {
        g.s.debts = g.s.debts.filter((d) => d.id !== debt.id);
        changed = true;
        continue;
      }
      if (availableCash(g.s, debtor.id) >= debt.amount) {
        g.s.debts = g.s.debts.filter((d) => d.id !== debt.id);
        transfer(g, debtor.id, debt.creditor, debt.amount);
        log(g, `${debtor.name} paid off ${money(debt.amount)} owed to ${debt.creditor === 'bank' ? 'the bank' : name(g, debt.creditor)} (${debt.reason}).`, 'money');
        changed = true;
      }
    }

    // A completed lease with a buy option asks the tenant to decide.
    if (!g.s.pending && !g.s.auction) {
      const lease = g.s.leases.find((l) => l.status === 'buyoutPending' && l.tenantId === g.s.turn.playerId);
      if (lease) {
        g.s.pending = { id: newId(g, 'p'), kind: 'leaseBuyout', playerId: lease.tenantId, leaseId: lease.id };
        changed = true;
      }
    }

    // Finish the move once nothing is left to resolve.
    if (g.s.turn.stage === 'resolving' && !g.s.pending && !g.s.auction) {
      const p = findPlayer(g.s, g.s.turn.playerId);
      g.s.turn.stage = p && p.status === 'active' && g.s.turn.extraRoll && !p.jailed ? 'preRoll' : 'postRoll';
      if (g.s.turn.stage === 'preRoll') log(g, `${name(g, p?.id)} rolled doubles and rolls again.`, 'move');
      g.s.turn.extraRoll = false;
      changed = true;
    }

    // If the current player is no longer active, move on right away. Anything
    // still running (an auction, another player's reaction) carries on and
    // blocks the next player until it is done.
    const current = findPlayer(g.s, g.s.turn.playerId);
    if (current && current.status !== 'active') {
      if (g.s.pending && g.s.pending.playerId === current.id) g.s.pending = null;
      advanceTurn(g);
      changed = true;
    }

    if (checkGameOver(g)) changed = true;
    if (!changed) break;
  }
  if (g.s.phase === 'playing') pruneInvalidOffers(g);
  refreshDeadline(g);
}

function checkGameOver(g: Ctx): boolean {
  if (g.s.phase !== 'playing') return false;
  if (activePlayers(g.s).length <= 1) {
    endGame(g, 'lastStanding');
    return true;
  }
  return false;
}

// ===========================================================================
// Money
// ===========================================================================

function transfer(g: Ctx, fromId: PlayerId | 'bank', to: Creditor, amount: number): void {
  if (amount <= 0) return;
  if (fromId !== 'bank') getPlayer(g.s, fromId).cash -= amount;
  if (to !== 'bank') {
    const target = findPlayer(g.s, to);
    if (target) target.cash += amount;
  }
}

function gain(g: Ctx, playerId: PlayerId, amount: number): void {
  if (amount <= 0) return;
  getPlayer(g.s, playerId).cash += amount;
}

/**
 * Make a player pay. If they cannot afford it the payment becomes a debt that
 * blocks the game until they raise the money or go bankrupt.
 */
function pay(g: Ctx, payerId: PlayerId, amount: number, creditor: Creditor, reason: string, leaseId?: string): void {
  if (amount <= 0) return;
  const payer = getPlayer(g.s, payerId);
  if (payer.status !== 'active') return;
  if (creditor !== 'bank' && !isActive(findPlayer(g.s, creditor))) creditor = 'bank';
  if (availableCash(g.s, payerId) >= amount) {
    transfer(g, payerId, creditor, amount);
    return;
  }
  const debt: Debt = { id: newId(g, 'd'), debtorId: payerId, creditor, amount, reason };
  if (leaseId) debt.leaseId = leaseId;
  g.s.debts.push(debt);
  log(g, `${payer.name} can't afford ${money(amount)} (${reason}) and is in debt! Raise cash or go bankrupt.`, 'danger');
}

/** Whether a player is still allowed to play an ability card this turn. */
function canStillPlayCard(g: Ctx, playerId: PlayerId): boolean {
  return !g.s.turn.cardsPlayed.includes(playerId);
}

function findCard(p: Player, type: CardType) {
  return p.cards.find((c) => c.type === type);
}

function openReaction(g: Ctx, playerId: PlayerId, card: 'shield' | 'insurance' | 'taxHaven', context: ReactionContext): boolean {
  const p = findPlayer(g.s, playerId);
  if (!p || p.status !== 'active' || g.s.pending) return false;
  if (!findCard(p, card) || !canStillPlayCard(g, playerId)) return false;
  g.s.pending = { id: newId(g, 'p'), kind: 'reaction', playerId, card, context };
  return true;
}

function demandRent(g: Ctx, payerId: PlayerId, collectorId: PlayerId, amount: number, tile: number): void {
  if (openReaction(g, payerId, 'shield', { kind: 'rent', payerId, collectorId, amount, tile })) return;
  payRent(g, payerId, collectorId, amount, tile);
}

function payRent(g: Ctx, payerId: PlayerId, collectorId: PlayerId, amount: number, tile: number): void {
  log(g, `${name(g, payerId)} pays ${money(amount)} rent to ${name(g, collectorId)} for ${tileDef(tile).name}.`, 'money');
  pay(g, payerId, amount, collectorId, `rent for ${tileDef(tile).name}`);
}

function chargeBankFee(g: Ctx, payerId: PlayerId, amount: number, reason: string, reactable: boolean): void {
  if (amount <= 0) return;
  if (reactable && openReaction(g, payerId, 'taxHaven', { kind: 'tax', payerId, amount, reason })) return;
  pay(g, payerId, amount, 'bank', reason);
}

// ===========================================================================
// Turn flow
// ===========================================================================

function requireCurrent(g: Ctx, actor: Player): void {
  if (g.s.turn.playerId !== actor.id) fail("It's not your turn");
}

function requireNoBlockers(g: Ctx): void {
  if (g.s.auction) fail('Wait for the auction to finish');
  if (g.s.pending) fail('Finish the current decision first');
  if (g.s.debts.length > 0) fail('Someone is in debt. Debts must be settled first');
}

function doRoll(g: Ctx, actor: Player): void {
  requireCurrent(g, actor);
  requireNoBlockers(g);
  if (g.s.turn.stage !== 'preRoll') fail('You already rolled');

  if (g.s.turn.luckyDice && !actor.jailed) {
    if (actor.rollMods.curse) {
      actor.rollMods.curse = false;
      g.s.turn.luckyDice = false;
      log(g, `A ghost's curse cancels ${actor.name}'s Lucky Dice!`, 'ghost');
    } else {
      g.s.turn.luckyDice = false;
      const a: [number, number] = [rollDie(g.s), rollDie(g.s)];
      const b: [number, number] = [rollDie(g.s), rollDie(g.s)];
      g.s.turn.stage = 'resolving';
      g.s.pending = { id: newId(g, 'p'), kind: 'diceChoice', playerId: actor.id, options: [a, b] };
      log(g, `${actor.name} rolls twice with Lucky Dice: ${a[0]}+${a[1]} or ${b[0]}+${b[1]}.`, 'card');
      return;
    }
  }

  let dice: [number, number] = [rollDie(g.s), rollDie(g.s)];
  if (actor.rollMods.curse) {
    actor.rollMods.curse = false;
    log(g, `A ghost curses ${actor.name}: their ${dice[0]}+${dice[1]} is re-rolled!`, 'ghost');
    dice = [rollDie(g.s), rollDie(g.s)];
  }
  useDice(g, actor, dice);
}

function chooseDice(g: Ctx, actor: Player, index: number): void {
  const p = g.s.pending;
  if (!p || p.kind !== 'diceChoice' || p.playerId !== actor.id) fail('Nothing to choose');
  const dice = p.options[index];
  if (!isInt(index) || !dice) fail('Invalid choice');
  g.s.pending = null;
  useDice(g, actor, dice);
}

function useDice(g: Ctx, actor: Player, dice: [number, number]): void {
  const total = dice[0] + dice[1];
  const doubles = dice[0] === dice[1];
  g.s.turn.lastDice = dice;
  g.s.turn.stage = 'resolving';
  log(g, `${actor.name} rolled ${dice[0]} + ${dice[1]} = ${total}${doubles ? ' (doubles!)' : ''}.`, 'move');

  if (actor.jailed) {
    if (doubles) {
      actor.jailed = false;
      actor.jailTurns = 0;
      log(g, `${actor.name} rolled doubles and walks out of detention.`, 'move');
      moveSteps(g, actor, total);
      return;
    }
    actor.jailTurns += 1;
    if (actor.jailTurns >= MAX_JAIL_ATTEMPTS) {
      actor.jailed = false;
      actor.jailTurns = 0;
      log(g, `${actor.name} served their time and pays the ${money(JAIL_FINE)} fine.`, 'money');
      pay(g, actor.id, JAIL_FINE, 'bank', 'detention fine');
      moveSteps(g, actor, total);
      return;
    }
    log(g, `${actor.name} stays in detention (attempt ${actor.jailTurns} of ${MAX_JAIL_ATTEMPTS}).`, 'move');
    return;
  }

  if (doubles) {
    g.s.turn.doublesCount += 1;
    if (g.s.turn.doublesCount >= 3) {
      log(g, `Three doubles in a row! ${actor.name} is detained for speeding.`, 'danger');
      sendToDetained(g, actor);
      return;
    }
    g.s.turn.extraRoll = true;
  }
  moveSteps(g, actor, total);
}

function moveSteps(g: Ctx, actor: Player, diceTotal: number): void {
  let steps = diceTotal + actor.rollMods.nudge;
  if (actor.rollMods.nudge !== 0) {
    log(g, `${actor.name}'s move is ${actor.rollMods.nudge > 0 ? 'pushed +' : 'cut '}${actor.rollMods.nudge} tile${Math.abs(actor.rollMods.nudge) === 1 ? '' : 's'}.`, 'ghost');
    actor.rollMods.nudge = 0;
  }
  steps = Math.max(1, steps);
  const from = actor.position;
  const to = (from + steps) % BOARD_SIZE;
  if (from + steps >= BOARD_SIZE) passStart(g, actor);
  actor.position = to;
  resolveLanding(g, actor, diceTotal);
}

function passStart(g: Ctx, actor: Player): void {
  const amount = salary(g.s);
  gain(g, actor.id, amount);
  const gotCard = actor.cards.length < MAX_CARDS && giveRandomCard(g, actor);
  log(g, `${actor.name} passes Start and collects ${money(amount)}${gotCard ? ' plus an ability card' : ''}.`, 'money');
}

function moveTo(g: Ctx, actor: Player, index: number, collectSalary: boolean, diceTotal: number): void {
  const from = actor.position;
  const distance = (index - from + BOARD_SIZE) % BOARD_SIZE;
  if (collectSalary && distance > 0 && from + distance >= BOARD_SIZE) passStart(g, actor);
  actor.position = index;
  resolveLanding(g, actor, diceTotal);
}

function sendToDetained(g: Ctx, actor: Player): void {
  actor.position = DETAINED_INDEX;
  actor.jailed = true;
  actor.jailTurns = 0;
  if (g.s.turn.playerId === actor.id) g.s.turn.extraRoll = false;
}

function resolveLanding(g: Ctx, actor: Player, diceTotal: number): void {
  const def = tileDef(actor.position);
  switch (def.type) {
    case 'country':
    case 'airport':
    case 'energy': {
      const t = tileState(g.s, def.index);
      if (!t.owner) {
        g.s.pending = { id: newId(g, 'p'), kind: 'buy', playerId: actor.id, tile: def.index };
        return;
      }
      if (t.mortgaged) {
        log(g, `${def.name} is mortgaged, so no rent is due.`, 'info');
        return;
      }
      const collector = rentCollector(g.s, def.index);
      if (!collector || collector === actor.id) return;
      if (!isActive(findPlayer(g.s, collector))) return;
      const rent = calcRent(g.s, def.index, diceTotal);
      if (rent <= 0) {
        log(g, `No rent is due on ${def.name} right now.`, 'info');
        return;
      }
      demandRent(g, actor.id, collector, rent, def.index);
      return;
    }
    case 'tax': {
      if (taxesWaived(g.s)) {
        log(g, `${def.name} is waived this election year.`, 'info');
        return;
      }
      const amount = def.taxAmount ?? 0;
      log(g, `${actor.name} owes ${money(amount)} ${def.name}.`, 'money');
      chargeBankFee(g, actor.id, amount, def.name, true);
      return;
    }
    case 'news':
      drawEvent(g, actor);
      return;
    case 'blackMarket': {
      if (actor.cards.length >= MAX_CARDS) {
        log(g, `${actor.name}'s hand is full, so the Black Market has nothing for them.`, 'card');
        return;
      }
      const offers = blackMarketOffers(g);
      g.s.pending = { id: newId(g, 'p'), kind: 'blackMarket', playerId: actor.id, offers };
      return;
    }
    case 'casino':
      if (availableCash(g.s, actor.id) >= 10) g.s.pending = { id: newId(g, 'p'), kind: 'casino', playerId: actor.id };
      return;
    case 'stock':
      g.s.pending = { id: newId(g, 'p'), kind: 'stock', playerId: actor.id };
      return;
    case 'deported':
      log(g, `${actor.name} is deported and detained.`, 'danger');
      sendToDetained(g, actor);
      return;
    case 'start':
    case 'detained':
    case 'summit':
      return;
  }
}

function payJailFine(g: Ctx, actor: Player): void {
  requireCurrent(g, actor);
  requireNoBlockers(g);
  if (!actor.jailed) fail('You are not detained');
  if (g.s.turn.stage !== 'preRoll') fail('You can only pay the fine before rolling');
  if (availableCash(g.s, actor.id) < JAIL_FINE) fail('Not enough cash');
  transfer(g, actor.id, 'bank', JAIL_FINE);
  actor.jailed = false;
  actor.jailTurns = 0;
  log(g, `${actor.name} pays ${money(JAIL_FINE)} and leaves detention.`, 'money');
}

function endTurn(g: Ctx, actor: Player): void {
  requireCurrent(g, actor);
  requireNoBlockers(g);
  if (g.s.turn.stage !== 'postRoll') fail(g.s.turn.stage === 'preRoll' ? 'You need to roll first' : 'Finish your move first');
  advanceTurn(g);
}

function advanceTurn(g: Ctx): void {
  const order = g.s.order;
  const currentIdx = order.indexOf(g.s.turn.playerId);
  let wrapped = false;
  let nextId: PlayerId | null = null;
  for (let step = 1; step <= order.length; step++) {
    const idx = (currentIdx + step) % order.length;
    if (currentIdx + step >= order.length) wrapped = true;
    const id = order[idx] as PlayerId;
    if (findPlayer(g.s, id)?.status === 'active') {
      nextId = id;
      break;
    }
  }
  if (!nextId) {
    checkGameOver(g);
    return;
  }
  if (wrapped) {
    endRound(g);
    if (g.s.phase !== 'playing') return;
  }
  startTurn(g, nextId);
}

function endRound(g: Ctx): void {
  const completed = g.s.round;
  // Stock market moves once per round.
  const stock = g.s.stock;
  let factor = 1 + (nextRandom(g.s) * 0.17 - 0.08);
  if (stock.crashRound !== null && completed >= stock.crashRound) {
    factor *= 0.5;
    stock.crashRound = null;
    log(g, 'The tech bubble bursts! The stock price halves.', 'event');
  }
  stock.price = clampStock(stock.price * factor);
  stock.history.push(stock.price);
  if (stock.history.length > 60) stock.history.splice(0, stock.history.length - 60);

  if (g.s.settings.maxRounds > 0 && completed >= g.s.settings.maxRounds) {
    endGame(g, 'rounds');
    return;
  }
  g.s.round += 1;
  g.s.effects = g.s.effects.filter((e) => e.expiresRound === undefined || g.s.round < e.expiresRound);
  log(g, `Round ${g.s.round} begins.`, 'system');
}

function clampStock(price: number): number {
  return Math.min(STOCK_MAX_PRICE, Math.max(STOCK_MIN_PRICE, Math.round(price)));
}

function startTurn(g: Ctx, playerId: PlayerId): void {
  g.s.turnNumber += 1;
  g.s.turn = freshTurn(playerId);
  g.s.effects = g.s.effects.filter((e) => e.untilTurnOf !== playerId && (e.expiresTurn === undefined || g.s.turnNumber < e.expiresTurn));

  // Lease payments: the tenant pays each lease once per round, at the start of their turn.
  for (const lease of g.s.leases.slice()) {
    if (lease.status !== 'active' || lease.tenantId !== playerId) continue;
    const tenant = getPlayer(g.s, playerId);
    if (availableCash(g.s, playerId) < lease.rent) {
      log(g, `${tenant.name} can't afford the ${money(lease.rent)} lease payment for ${tileDef(lease.tile).name}. The lease ends.`, 'danger');
      endLease(g, lease);
      pay(g, playerId, lease.rent, lease.ownerId, `lease payment for ${tileDef(lease.tile).name}`, lease.id);
      continue;
    }
    transfer(g, playerId, lease.ownerId, lease.rent);
    lease.paymentsMade += 1;
    log(g, `${tenant.name} pays ${money(lease.rent)} lease for ${tileDef(lease.tile).name} to ${name(g, lease.ownerId)} (${lease.paymentsMade}/${lease.rounds}).`, 'money');
    if (lease.paymentsMade >= lease.rounds) {
      if (lease.buyout !== null) {
        lease.status = 'buyoutPending';
        log(g, `The lease on ${tileDef(lease.tile).name} is complete. ${tenant.name} can buy it for ${money(lease.buyout)}.`, 'trade');
      } else {
        log(g, `The lease on ${tileDef(lease.tile).name} is complete. It returns to ${name(g, lease.ownerId)}.`, 'trade');
        endLease(g, lease);
      }
    }
  }
}

function endGame(g: Ctx, reason: 'rounds' | 'lastStanding'): void {
  g.s.phase = 'ended';
  g.s.endReason = reason;
  g.s.pending = null;
  g.s.auction = null;
  g.s.deadline = null;
  const active = g.s.players.filter((p) => p.status === 'active');
  const ranked = active
    .map((p) => ({ p, worth: netWorth(g.s, p.id) }))
    .sort((a, b) => b.worth - a.worth || b.p.cash - a.p.cash);
  const out = g.s.players
    .filter((p) => p.status !== 'active')
    .sort((a, b) => (b.bankruptOrder ?? 0) - (a.bankruptOrder ?? 0));
  g.s.standings = [
    ...ranked.map((r, i) => ({ playerId: r.p.id, netWorth: r.worth, rank: i + 1 })),
    ...out.map((p, i) => ({ playerId: p.id, netWorth: 0, rank: ranked.length + i + 1 })),
  ];
  g.s.winnerId = ranked[0]?.p.id ?? null;
  log(g, reason === 'rounds' ? `Time's up! ${name(g, g.s.winnerId)} wins with the highest net worth.` : `${name(g, g.s.winnerId)} is the last one standing and wins!`, 'system');
}

// ===========================================================================
// Buying and auctions
// ===========================================================================

function buyPending(g: Ctx, actor: Player): void {
  const p = g.s.pending;
  if (!p || p.kind !== 'buy' || p.playerId !== actor.id) fail('Nothing to buy');
  const price = tileDef(p.tile).price ?? 0;
  if (availableCash(g.s, actor.id) < price) fail('Not enough cash');
  transfer(g, actor.id, 'bank', price);
  tileState(g.s, p.tile).owner = actor.id;
  g.s.pending = null;
  log(g, `${actor.name} bought ${tileDef(p.tile).name} for ${money(price)}.`, 'money');
}

function declineBuy(g: Ctx, actor: Player): void {
  const p = g.s.pending;
  if (!p || p.kind !== 'buy' || p.playerId !== actor.id) fail('Nothing to decline');
  g.s.pending = null;
  if (g.s.settings.auctions) {
    g.s.auction = {
      id: newId(g, 'a'),
      tile: p.tile,
      sellerId: null,
      minBid: BANK_AUCTION_MIN_BID,
      highBid: 0,
      highBidderId: null,
      endsAt: g.now + AUCTION_DURATION_MS,
    };
    log(g, `${actor.name} passes on ${tileDef(p.tile).name}. It goes to auction!`, 'auction');
  } else {
    log(g, `${actor.name} passes on ${tileDef(p.tile).name}.`, 'info');
  }
}

function startPlayerAuction(g: Ctx, actor: Player, tile: number, minPrice: number): void {
  requireManage(g, actor);
  if (!isInt(tile) || !isOwnable(tile)) fail('Invalid property');
  if (g.s.auction) fail('Another auction is running');
  if (g.s.turn.auctionsStarted.includes(actor.id)) fail('You can only start one auction per turn');
  const blocker = transferBlocker(g.s, actor.id, tile);
  if (blocker) fail(blocker);
  const floor = auctionFloor(g.s, tile);
  if (!isInt(minPrice) || minPrice < floor) fail(`The minimum price must be at least ${money(floor)}`);
  if (minPrice > 100_000) fail('Minimum price is too high');
  g.s.turn.auctionsStarted.push(actor.id);
  g.s.auction = {
    id: newId(g, 'a'),
    tile,
    sellerId: actor.id,
    minBid: minPrice,
    highBid: 0,
    highBidderId: null,
    endsAt: g.now + AUCTION_DURATION_MS,
  };
  log(g, `${actor.name} auctions ${tileDef(tile).name}${tileState(g.s, tile).mortgaged ? ' (mortgaged)' : ''}. Minimum bid ${money(minPrice)}.`, 'auction');
}

function bid(g: Ctx, actor: Player, amount: number): void {
  const a = g.s.auction;
  if (!a) fail('There is no auction');
  if (g.now >= a.endsAt) fail('The auction has ended');
  if (a.sellerId === actor.id) fail("You can't bid on your own auction");
  if (!isInt(amount)) fail('Bids must be whole dollars');
  const minimum = a.highBidderId ? a.highBid + AUCTION_MIN_INCREMENT : a.minBid;
  if (amount < minimum) fail(`Bid at least ${money(minimum)}`);
  if (a.highBidderId === actor.id) fail('You already have the highest bid');
  if (g.s.debts.some((d) => d.debtorId === actor.id)) fail("You can't bid while you're in debt");
  if (actor.cash < amount) fail('Not enough cash');
  a.highBid = amount;
  a.highBidderId = actor.id;
  a.endsAt = Math.max(a.endsAt, g.now + AUCTION_EXTEND_MS);
  log(g, `${actor.name} bids ${money(amount)}.`, 'auction');
}

function finishAuction(g: Ctx): void {
  const a = g.s.auction;
  if (!a) return;
  g.s.auction = null;
  const t = tileState(g.s, a.tile);
  const winner = a.highBidderId ? findPlayer(g.s, a.highBidderId) : undefined;
  const sellerOk = a.sellerId === null ? !t.owner : t.owner === a.sellerId && isActive(findPlayer(g.s, a.sellerId));
  if (!winner || !isActive(winner) || winner.cash < a.highBid || !sellerOk) {
    log(g, `The auction for ${tileDef(a.tile).name} ends with no sale.`, 'auction');
    return;
  }
  transfer(g, winner.id, a.sellerId ?? 'bank', a.highBid);
  t.owner = winner.id;
  log(g, `${winner.name} wins ${tileDef(a.tile).name} for ${money(a.highBid)}${a.sellerId ? ` from ${name(g, a.sellerId)}` : ''}.`, 'auction');
}

// ===========================================================================
// Property management
// ===========================================================================

/** Property management is allowed on your own turn, or any time while you are in debt. */
function requireManage(g: Ctx, actor: Player): void {
  if (actor.status !== 'active') fail('You are no longer playing');
  const inDebt = g.s.debts.some((d) => d.debtorId === actor.id);
  if (inDebt) return;
  if (g.s.turn.playerId !== actor.id) fail('You can only manage properties on your turn (or while in debt)');
  if (g.s.pending && g.s.pending.playerId !== actor.id) fail('Wait for the current decision');
}

function build(g: Ctx, actor: Player, tile: number): void {
  requireManage(g, actor);
  if (!isInt(tile)) fail('Invalid property');
  const blocker = buildBlocker(g.s, actor.id, tile);
  if (blocker) fail(blocker);
  const cost = buildCost(g.s, tile);
  transfer(g, actor.id, 'bank', cost);
  const t = tileState(g.s, tile);
  t.level += 1;
  log(g, `${actor.name} built ${t.level === 5 ? 'a hotel' : `house #${t.level}`} on ${tileDef(tile).name} for ${money(cost)}.`, 'money');
}

function demolish(g: Ctx, actor: Player, tile: number): void {
  requireManage(g, actor);
  if (!isInt(tile)) fail('Invalid property');
  const blocker = demolishBlocker(g.s, actor.id, tile);
  if (blocker) fail(blocker);
  const refund = demolishRefund(tile);
  tileState(g.s, tile).level -= 1;
  gain(g, actor.id, refund);
  log(g, `${actor.name} demolished a building on ${tileDef(tile).name} (+${money(refund)}).`, 'money');
}

function mortgage(g: Ctx, actor: Player, tile: number): void {
  requireManage(g, actor);
  if (!isInt(tile)) fail('Invalid property');
  const blocker = mortgageBlocker(g.s, actor.id, tile);
  if (blocker) fail(blocker);
  const value = mortgageValue(tile);
  tileState(g.s, tile).mortgaged = true;
  gain(g, actor.id, value);
  log(g, `${actor.name} mortgaged ${tileDef(tile).name} (+${money(value)}).`, 'money');
}

function unmortgage(g: Ctx, actor: Player, tile: number): void {
  requireManage(g, actor);
  if (!isInt(tile)) fail('Invalid property');
  const blocker = unmortgageBlocker(g.s, actor.id, tile);
  if (blocker) fail(blocker);
  const cost = unmortgageCost(tile);
  transfer(g, actor.id, 'bank', cost);
  tileState(g.s, tile).mortgaged = false;
  log(g, `${actor.name} lifted the mortgage on ${tileDef(tile).name} (-${money(cost)}).`, 'money');
}

function sellToBank(g: Ctx, actor: Player, tile: number): void {
  requireManage(g, actor);
  if (!isInt(tile)) fail('Invalid property');
  const blocker = transferBlocker(g.s, actor.id, tile);
  if (blocker) fail(blocker);
  const value = bankSellValue(g.s, tile);
  const t = tileState(g.s, tile);
  t.owner = null;
  t.mortgaged = false;
  t.level = 0;
  gain(g, actor.id, value);
  log(g, `${actor.name} sold ${tileDef(tile).name} to the bank for ${money(value)}.`, 'money');
}

// ===========================================================================
// Trading
// ===========================================================================

function validateTrade(g: Ctx, t: Omit<Trade, 'id' | 'createdAt'>, checkCash = true): void {
  const from = findPlayer(g.s, t.fromId);
  const to = findPlayer(g.s, t.toId);
  if (!from || !to || !isActive(from) || !isActive(to)) fail('Both players must still be playing');
  if (from.id === to.id) fail("You can't trade with yourself");
  for (const n of [t.offerCash, t.requestCash]) if (!isInt(n) || n < 0) fail('Cash amounts must be whole, non-negative numbers');
  const allTiles = [...t.offerTiles, ...t.requestTiles];
  if (new Set(allTiles).size !== allTiles.length) fail('A property appears twice in the trade');
  if (allTiles.length === 0 && t.offerCash === 0 && t.requestCash === 0) fail('The trade is empty');
  if (t.offerTiles.length === 0 && t.requestTiles.length === 0 && t.offerCash > 0 && t.requestCash > 0) fail('Trade cash for property, not cash for cash');
  for (const tile of t.offerTiles) {
    if (!isInt(tile)) fail('Invalid property');
    const b = transferBlocker(g.s, from.id, tile);
    if (b) fail(`${tileDef(tile).name}: ${b}`);
  }
  for (const tile of t.requestTiles) {
    if (!isInt(tile)) fail('Invalid property');
    const b = transferBlocker(g.s, to.id, tile);
    if (b) fail(`${tileDef(tile).name}: ${b.replace('You do not own', `${to.name} does not own`)}`);
  }
  if (!checkCash) return;
  if (availableCash(g.s, from.id) < t.offerCash) fail(`${from.name} does not have enough cash`);
  if (availableCash(g.s, to.id) < t.requestCash) fail(`${to.name} does not have enough cash`);
}

function proposeTrade(g: Ctx, actor: Player, offer: { toId: PlayerId; offerCash: number; offerTiles: number[]; requestCash: number; requestTiles: number[] }): void {
  if (!Array.isArray(offer.offerTiles) || !Array.isArray(offer.requestTiles)) fail('Invalid trade');
  if (offer.offerTiles.length > 28 || offer.requestTiles.length > 28) fail('Invalid trade');
  if (g.s.trades.filter((t) => t.fromId === actor.id).length >= MAX_PENDING_TRADES_PER_PLAYER) fail(`You can have at most ${MAX_PENDING_TRADES_PER_PLAYER} open trade offers`);
  const t = {
    fromId: actor.id,
    toId: offer.toId,
    offerCash: offer.offerCash,
    offerTiles: offer.offerTiles.slice(),
    requestCash: offer.requestCash,
    requestTiles: offer.requestTiles.slice(),
  };
  validateTrade(g, t);
  g.s.trades.push({ ...t, id: newId(g, 't'), createdAt: g.now });
  actor.lastProposalTurn = g.s.turnNumber;
  log(g, `${actor.name} sent a trade offer to ${name(g, offer.toId)}.`, 'trade');
}

function respondTrade(g: Ctx, actor: Player, tradeId: string, accept: boolean): void {
  const trade = g.s.trades.find((t) => t.id === tradeId);
  if (!trade) fail('That trade no longer exists');
  if (trade.toId !== actor.id) fail('This trade is not for you');
  if (accept) validateTrade(g, trade);
  g.s.trades = g.s.trades.filter((t) => t.id !== tradeId);
  if (!accept) {
    log(g, `${actor.name} declined ${name(g, trade.fromId)}'s trade.`, 'trade');
    return;
  }
  transfer(g, trade.fromId, trade.toId, trade.offerCash);
  transfer(g, trade.toId, trade.fromId, trade.requestCash);
  for (const tile of trade.offerTiles) tileState(g.s, tile).owner = trade.toId;
  for (const tile of trade.requestTiles) tileState(g.s, tile).owner = trade.fromId;
  log(g, `${actor.name} accepted ${name(g, trade.fromId)}'s trade.`, 'trade');
}

function cancelTrade(g: Ctx, actor: Player, tradeId: string): void {
  const trade = g.s.trades.find((t) => t.id === tradeId);
  if (!trade) fail('That trade no longer exists');
  if (trade.fromId !== actor.id) fail('Only the sender can cancel a trade');
  g.s.trades = g.s.trades.filter((t) => t.id !== tradeId);
}

/** Remove trade and lease offers that can no longer happen (ownership changed etc.). */
function pruneInvalidOffers(g: Ctx): void {
  g.s.trades = g.s.trades.filter((t) => {
    try {
      validateTrade(g, t, false);
      return true;
    } catch {
      return false;
    }
  });
  g.s.leases = g.s.leases.filter((l) => {
    if (l.status !== 'offered') return true;
    const t = tileState(g.s, l.tile);
    const optionOk = l.buyout === null || !leaseBuyOptionBlocker(g.s, l.tile);
    return optionOk && t.owner === l.ownerId && !t.mortgaged && !t.leaseId && isActive(findPlayer(g.s, l.tenantId)) && isActive(findPlayer(g.s, l.ownerId));
  });
}

// ===========================================================================
// Leasing
// ===========================================================================

function proposeLease(g: Ctx, actor: Player, toId: PlayerId, tile: number, rent: number, rounds: number, buyout: number | null): void {
  if (!isInt(tile)) fail('Invalid property');
  const tenant = findPlayer(g.s, toId);
  if (!tenant || !isActive(tenant)) fail('That player is not playing');
  if (tenant.id === actor.id) fail("You can't lease to yourself");
  const blocker = leaseBlocker(g.s, actor.id, tile);
  if (blocker) fail(blocker);
  const minRent = leaseMinRent(tile);
  if (!isInt(rent) || rent < minRent) fail(`Rent must be at least ${money(minRent)} per round (10% of the price)`);
  if (rent > 100_000) fail('Rent is too high');
  if (!isInt(rounds) || rounds < LEASE_MIN_ROUNDS || rounds > LEASE_MAX_ROUNDS) fail(`A lease lasts ${LEASE_MIN_ROUNDS} to ${LEASE_MAX_ROUNDS} rounds`);
  if (buyout !== null) {
    if (!isInt(buyout) || buyout < 0 || buyout > 100_000) fail('Invalid buy price');
    const optionBlocker = leaseBuyOptionBlocker(g.s, tile);
    if (optionBlocker) fail(optionBlocker);
    const price = tileDef(tile).price ?? 0;
    if (rent * rounds + buyout < price) fail(`Total lease payments plus the buy price must be at least the property price (${money(price)})`);
  }
  const lease: Lease = {
    id: newId(g, 'l'),
    tile,
    ownerId: actor.id,
    tenantId: tenant.id,
    rent,
    rounds,
    buyout,
    status: 'offered',
    paymentsMade: 0,
    createdAt: g.now,
  };
  g.s.leases.push(lease);
  actor.lastProposalTurn = g.s.turnNumber;
  log(g, `${actor.name} offers to lease ${tileDef(tile).name} to ${tenant.name}: ${money(rent)}/round for ${rounds} rounds${buyout !== null ? `, option to buy for ${money(buyout)}` : ''}.`, 'trade');
}

function respondLease(g: Ctx, actor: Player, leaseId: string, accept: boolean): void {
  const lease = getLease(g.s, leaseId);
  if (!lease || lease.status !== 'offered') fail('That lease offer no longer exists');
  if (lease.tenantId !== actor.id) fail('This lease offer is not for you');
  if (!accept) {
    g.s.leases = g.s.leases.filter((l) => l.id !== leaseId);
    log(g, `${actor.name} declined the lease on ${tileDef(lease.tile).name}.`, 'trade');
    return;
  }
  const t = tileState(g.s, lease.tile);
  if (t.owner !== lease.ownerId || t.mortgaged || t.leaseId || !isActive(findPlayer(g.s, lease.ownerId))) {
    fail('This lease offer is no longer valid');
  }
  if (lease.buyout !== null && leaseBuyOptionBlocker(g.s, lease.tile)) fail('This lease offer is no longer valid');
  if (g.s.auction?.tile === lease.tile) fail('This property is being auctioned');
  lease.status = 'active';
  t.leaseId = lease.id;
  log(g, `${actor.name} now leases ${tileDef(lease.tile).name} from ${name(g, lease.ownerId)}.`, 'trade');
}

function cancelLeaseOffer(g: Ctx, actor: Player, leaseId: string): void {
  const lease = getLease(g.s, leaseId);
  if (!lease || lease.status !== 'offered') fail('That lease offer no longer exists');
  if (lease.ownerId !== actor.id) fail('Only the owner can cancel this offer');
  g.s.leases = g.s.leases.filter((l) => l.id !== leaseId);
}

function terminateLease(g: Ctx, actor: Player, leaseId: string): void {
  requireManage(g, actor);
  const lease = getLease(g.s, leaseId);
  if (!lease || lease.status === 'offered') fail('That lease is not active');
  if (lease.ownerId !== actor.id && lease.tenantId !== actor.id) fail('This is not your lease');
  if (lease.status === 'buyoutPending') fail('Decide on the buy option instead');
  const penalty = lease.rent * LEASE_TERMINATION_MULT;
  const other = lease.ownerId === actor.id ? lease.tenantId : lease.ownerId;
  if (availableCash(g.s, actor.id) < penalty) fail(`Ending early costs ${money(penalty)}`);
  transfer(g, actor.id, other, penalty);
  endLease(g, lease);
  log(g, `${actor.name} ended the lease on ${tileDef(lease.tile).name} early and paid ${name(g, other)} ${money(penalty)}.`, 'trade');
}

function leaseBuyoutRespond(g: Ctx, actor: Player, buy: boolean): void {
  const p = g.s.pending;
  if (!p || p.kind !== 'leaseBuyout' || p.playerId !== actor.id) fail('Nothing to decide');
  const lease = getLease(g.s, p.leaseId);
  if (!lease || lease.status !== 'buyoutPending' || lease.buyout === null) {
    g.s.pending = null;
    return;
  }
  if (buy) {
    if (availableCash(g.s, actor.id) < lease.buyout) fail('Not enough cash');
    transfer(g, actor.id, lease.ownerId, lease.buyout);
    const t = tileState(g.s, lease.tile);
    endLease(g, lease);
    t.owner = actor.id;
    log(g, `${actor.name} exercised the buy option and now owns ${tileDef(lease.tile).name} (paid ${money(lease.buyout)}).`, 'trade');
  } else {
    endLease(g, lease);
    log(g, `${actor.name} chose not to buy ${tileDef(lease.tile).name}. It returns to ${name(g, lease.ownerId)}.`, 'trade');
  }
  g.s.pending = null;
}

function endLease(g: Ctx, lease: Lease): void {
  const t = g.s.tiles[lease.tile];
  if (t && t.leaseId === lease.id) t.leaseId = null;
  g.s.leases = g.s.leases.filter((l) => l.id !== lease.id);
  if (g.s.pending?.kind === 'leaseBuyout' && g.s.pending.leaseId === lease.id) g.s.pending = null;
}

// ===========================================================================
// Pending decisions: events, black market, casino, stock, reactions
// ===========================================================================

function closePending(g: Ctx, actor: Player, kind: Pending['kind']): void {
  const p = g.s.pending;
  if (!p || p.kind !== kind || p.playerId !== actor.id) fail('Nothing to close');
  g.s.pending = null;
}

function blackMarketOffers(g: Ctx): { type: CardType; price: number }[] {
  const pool = CARD_TYPES.slice();
  const offers: { type: CardType; price: number }[] = [];
  for (let i = 0; i < 3 && pool.length > 0; i++) {
    const type = pickWeighted(g.s, pool, (t) => CARDS[t].weight);
    pool.splice(pool.indexOf(type), 1);
    offers.push({ type, price: CARDS[type].price });
  }
  return offers;
}

function blackMarketBuy(g: Ctx, actor: Player, index: number): void {
  const p = g.s.pending;
  if (!p || p.kind !== 'blackMarket' || p.playerId !== actor.id) fail('The Black Market is closed');
  const offer = isInt(index) ? p.offers[index] : undefined;
  if (!offer) fail('Invalid offer');
  if (actor.cards.length >= MAX_CARDS) fail(`You can hold at most ${MAX_CARDS} cards`);
  if (availableCash(g.s, actor.id) < offer.price) fail('Not enough cash');
  transfer(g, actor.id, 'bank', offer.price);
  actor.cards.push({ id: newId(g, 'c'), type: offer.type });
  g.s.pending = null;
  log(g, `${actor.name} bought a ${CARDS[offer.type].name} card on the Black Market.`, 'card');
}

const CASINO_ODDS: Record<CasinoMode, { chance: number; payout: number; label: string }> = {
  safe: { chance: 0.6, payout: 1.5, label: 'safe bet' },
  flip: { chance: 0.5, payout: 2, label: 'coin flip' },
  longshot: { chance: 0.2, payout: 5, label: 'long shot' },
};

function casinoBet(g: Ctx, actor: Player, mode: CasinoMode, amount: number): void {
  const p = g.s.pending;
  if (!p || p.kind !== 'casino' || p.playerId !== actor.id) fail('The casino is closed');
  const odds = CASINO_ODDS[mode];
  if (!odds) fail('Invalid bet type');
  const max = Math.min(CASINO_MAX_BET, availableCash(g.s, actor.id));
  if (!isInt(amount) || amount < 10 || amount > max) fail(`Bet between $10 and ${money(max)}`);
  g.s.pending = null;
  if (nextRandom(g.s) < odds.chance) {
    const winnings = Math.floor(amount * odds.payout) - amount;
    gain(g, actor.id, winnings);
    log(g, `${actor.name} wins the ${odds.label} at the Casino: +${money(winnings)}!`, 'money');
  } else {
    transfer(g, actor.id, 'bank', amount);
    log(g, `${actor.name} loses ${money(amount)} on a ${odds.label} at the Casino.`, 'money');
  }
}

function stockBuy(g: Ctx, actor: Player, shares: number): void {
  const p = g.s.pending;
  if (!p || p.kind !== 'stock' || p.playerId !== actor.id) fail('You can only buy shares at the Stock Exchange');
  if (!isInt(shares) || shares < 1 || shares > 10_000) fail('Invalid number of shares');
  const cost = shares * g.s.stock.price;
  if (availableCash(g.s, actor.id) < cost) fail('Not enough cash');
  transfer(g, actor.id, 'bank', cost);
  actor.shares += shares;
  log(g, `${actor.name} bought ${shares} share${shares === 1 ? '' : 's'} at ${money(g.s.stock.price)}.`, 'money');
}

function stockSell(g: Ctx, actor: Player, shares: number): void {
  const p = g.s.pending;
  const atExchange = p && p.kind === 'stock' && p.playerId === actor.id;
  const inDebt = g.s.debts.some((d) => d.debtorId === actor.id);
  if (!atExchange && !inDebt) fail('You can sell shares at the Stock Exchange, or any time you are in debt');
  if (!isInt(shares) || shares < 1 || shares > actor.shares) fail('Invalid number of shares');
  const value = shares * g.s.stock.price;
  actor.shares -= shares;
  gain(g, actor.id, value);
  log(g, `${actor.name} sold ${shares} share${shares === 1 ? '' : 's'} for ${money(value)}.`, 'money');
}

/** Show the card just played to everyone, with the log line it produced. */
function flashCard(g: Ctx, actor: Player, card: CardType): void {
  const text = g.s.log[g.s.log.length - 1]?.text ?? `${actor.name} played ${CARDS[card].name}.`;
  g.s.cardFlash = { card, playerId: actor.id, text, serial: (g.s.cardFlash?.serial ?? 0) + 1 };
}

function reactionRespond(g: Ctx, actor: Player, use: boolean): void {
  const p = g.s.pending;
  if (!p || p.kind !== 'reaction' || p.playerId !== actor.id) fail('Nothing to react to');
  g.s.pending = null;
  const ctx = p.context;
  if (use) {
    const card = findCard(actor, p.card);
    if (!card) fail('You no longer have that card');
    actor.cards = actor.cards.filter((c) => c.id !== card.id);
    g.s.turn.cardsPlayed.push(actor.id);
  }
  switch (ctx.kind) {
    case 'rent':
      if (use) log(g, `${actor.name} raises a Shield and pays no rent on ${tileDef(ctx.tile).name}!`, 'card');
      else payRent(g, ctx.payerId, ctx.collectorId, ctx.amount, ctx.tile);
      return;
    case 'tax':
      if (use) log(g, `${actor.name} uses a Tax Haven and skips the ${money(ctx.amount)} ${ctx.reason}.`, 'card');
      else pay(g, ctx.payerId, ctx.amount, 'bank', ctx.reason);
      return;
    case 'destroy':
      if (use) log(g, `${actor.name}'s Insurance saves the building on ${tileDef(ctx.tile).name}!`, 'card');
      else applyDestroy(g, ctx.tile, ctx.reason);
      return;
  }
}

function destroyBuilding(g: Ctx, tile: number, byPlayerId: PlayerId | null, reason: string): void {
  const t = tileState(g.s, tile);
  if (t.level <= 0 || !t.owner) return;
  if (openReaction(g, t.owner, 'insurance', { kind: 'destroy', tile, byPlayerId, reason })) return;
  applyDestroy(g, tile, reason);
}

function applyDestroy(g: Ctx, tile: number, reason: string): void {
  const t = tileState(g.s, tile);
  if (t.level <= 0) return;
  t.level -= 1;
  log(g, `A building on ${tileDef(tile).name} was destroyed (${reason}).`, 'danger');
}

// ===========================================================================
// World News
// ===========================================================================

function drawEvent(g: Ctx, actor: Player): void {
  for (let attempts = 0; attempts < EVENTS.length * 2; attempts++) {
    if (g.s.eventDeck.length === 0) g.s.eventDeck = shuffle(g.s, EVENTS.map((e) => e.id));
    const id = g.s.eventDeck.shift() as string;
    const event = getEvent(id);
    if (event.canDraw && !event.canDraw(g.s, actor)) continue;
    const serial = (g.s.news?.serial ?? 0) + 1;
    if (event.category === 'choice') {
      g.s.news = { eventId: id, title: event.title, text: event.text, playerId: actor.id, round: g.s.round, serial };
      g.s.pending = { id: newId(g, 'p'), kind: 'eventChoice', playerId: actor.id, eventId: id };
      log(g, `World News for ${actor.name}: ${event.title}.`, 'event');
      return;
    }
    // Set the flash before applying, since applying can move the player.
    g.s.news = { eventId: id, title: event.title, text: event.text, playerId: actor.id, round: g.s.round, serial };
    const flash = g.s.news;
    const text = event.apply ? event.apply(eventApi(g, actor)) : event.text;
    flash.text = text;
    log(g, `World News: ${text}`, 'event');
    return;
  }
}

function chooseEventOption(g: Ctx, actor: Player, option: number): void {
  const p = g.s.pending;
  if (!p || p.kind !== 'eventChoice' || p.playerId !== actor.id) fail('Nothing to choose');
  const event = getEvent(p.eventId);
  const opt = isInt(option) ? event.options?.[option] : undefined;
  if (!opt) fail('Invalid option');
  const api = eventApi(g, actor);
  if (opt.available && !opt.available(api)) fail("You can't pick that option right now");
  g.s.pending = null;
  const text = opt.apply(api);
  if (g.s.news && g.s.news.eventId === event.id) {
    g.s.news.text = text;
    g.s.news.serial += 1;
  }
  log(g, `World News: ${text}`, 'event');
}

function eventApi(g: Ctx, actor: Player): EventApi {
  const diceTotal = () => (g.s.turn.lastDice ? g.s.turn.lastDice[0] + g.s.turn.lastDice[1] : 7);
  return {
    state: g.s,
    player: actor,
    random: () => nextRandom(g.s),
    pick: (items) => pick(g.s, items),
    gain: (id, amount) => gain(g, id, amount),
    charge: (id, amount, to, reason, reactable) => {
      if (reactable && to === 'bank' && id === actor.id) chargeBankFee(g, id, amount, reason, true);
      else pay(g, id, amount, to, reason);
    },
    moveTo: (index, collectSalary) => moveTo(g, actor, index, collectSalary, diceTotal()),
    moveBy: (steps) => {
      if (steps >= 0) moveTo(g, actor, (actor.position + steps) % BOARD_SIZE, true, diceTotal());
      else moveTo(g, actor, (actor.position + steps + BOARD_SIZE) % BOARD_SIZE, false, diceTotal());
    },
    sendToDetained: () => sendToDetained(g, actor),
    addEffect: (effect) => {
      g.s.effects.push({ ...effect, id: newId(g, 'e') } as Effect);
    },
    giveCard: (id) => {
      const p = getPlayer(g.s, id);
      if (p.cards.length >= MAX_CARDS) return false;
      return giveRandomCard(g, p);
    },
    removeRandomCard: (id) => {
      const p = getPlayer(g.s, id);
      if (p.cards.length === 0) return false;
      const idx = randInt(g.s, 0, p.cards.length - 1);
      p.cards.splice(idx, 1);
      return true;
    },
    destroyBuilding: (index, reason) => destroyBuilding(g, index, null, reason),
    stockMultiply: (factor) => {
      g.s.stock.price = clampStock(g.s.stock.price * factor);
      g.s.stock.history.push(g.s.stock.price);
    },
    scheduleStockCrash: (inRounds) => {
      g.s.stock.crashRound = g.s.round + inRounds - 1;
    },
    buyProperty: (index, price) => {
      const t = tileState(g.s, index);
      if (t.owner || availableCash(g.s, actor.id) < price) return;
      transfer(g, actor.id, 'bank', price);
      t.owner = actor.id;
    },
  };
}

function giveRandomCard(g: Ctx, p: Player): boolean {
  if (p.cards.length >= MAX_CARDS) return false;
  const type = pickWeighted(g.s, CARD_TYPES, (t) => CARDS[t].weight);
  p.cards.push({ id: newId(g, 'c'), type });
  return true;
}

// ===========================================================================
// Ability cards
// ===========================================================================

function playCard(g: Ctx, actor: Player, cardId: string, target: { tile?: number; playerId?: PlayerId } | undefined): void {
  const card = actor.cards.find((c) => c.id === cardId);
  if (!card) fail("You don't have that card");
  const def = CARDS[card.type];
  if (def.timing === 'reaction') fail(`${def.name} is played automatically when it's needed`);
  if (!canStillPlayCard(g, actor.id)) fail('You can only play one card per turn');
  requireCurrent(g, actor);
  if (g.s.auction) fail('Wait for the auction to finish');

  const consume = () => {
    actor.cards = actor.cards.filter((c) => c.id !== card.id);
    g.s.turn.cardsPlayed.push(actor.id);
  };

  switch (card.type) {
    case 'teleport': {
      requireNoBlockers(g);
      if (g.s.turn.stage !== 'preRoll') fail('Play Teleport before rolling');
      if (actor.jailed) fail("You can't teleport out of detention");
      const tile = target?.tile;
      if (!isInt(tile) || tile < 0 || tile >= BOARD_SIZE) fail('Pick a tile to teleport to');
      if (tile === actor.position) fail('You are already there');
      consume();
      log(g, `${actor.name} teleports to ${tileDef(tile).name}!`, 'card');
      g.s.turn.stage = 'resolving';
      g.s.turn.teleported = true;
      g.s.turn.extraRoll = false;
      g.s.turn.lastDice = null;
      actor.position = tile;
      resolveLanding(g, actor, 7);
      return;
    }
    case 'doubleRent': {
      if (g.s.pending) fail('Finish the current decision first');
      const tile = target?.tile;
      if (!isInt(tile) || !isOwnable(tile)) fail('Pick one of your properties');
      if (rentCollector(g.s, tile) !== actor.id) fail('You must collect the rent on that property');
      consume();
      g.s.effects.push({ id: newId(g, 'e'), kind: 'rentMult', label: `Double Rent: ${tileDef(tile).name}`, scope: { kind: 'tile', tile }, mult: 2, untilTurnOf: actor.id });
      log(g, `${actor.name} plays Double Rent on ${tileDef(tile).name} until their next turn.`, 'card');
      return;
    }
    case 'sabotage': {
      if (g.s.pending) fail('Finish the current decision first');
      const tile = target?.tile;
      if (!isInt(tile) || !isOwnable(tile) || tileDef(tile).type !== 'country') fail('Pick an opponent property with a building');
      const t = tileState(g.s, tile);
      if (!t.owner || t.owner === actor.id || t.level <= 0) fail('Pick an opponent property with a building');
      consume();
      log(g, `${actor.name} sabotages ${tileDef(tile).name}!`, 'card');
      destroyBuilding(g, tile, actor.id, `sabotage by ${actor.name}`);
      return;
    }
    case 'luckyDice': {
      requireNoBlockers(g);
      if (g.s.turn.stage !== 'preRoll') fail('Play Lucky Dice before rolling');
      if (actor.jailed) fail("Lucky Dice doesn't work in detention");
      if (g.s.turn.luckyDice) fail('Lucky Dice is already active');
      consume();
      g.s.turn.luckyDice = true;
      log(g, `${actor.name} plays Lucky Dice: two rolls, pick the better one.`, 'card');
      return;
    }
    case 'lawyer': {
      requireNoBlockers(g);
      if (!actor.jailed) fail('You are not detained');
      if (g.s.turn.stage !== 'preRoll') fail('Play Lawyer before rolling');
      consume();
      actor.jailed = false;
      actor.jailTurns = 0;
      log(g, `${actor.name}'s Lawyer gets them out of detention.`, 'card');
      return;
    }
    case 'steal': {
      if (g.s.pending) fail('Finish the current decision first');
      const victim = target?.playerId ? findPlayer(g.s, target.playerId) : undefined;
      if (!victim || !isActive(victim) || victim.id === actor.id) fail('Pick another player');
      if (victim.cards.length === 0) fail(`${victim.name} has no cards`);
      consume();
      const idx = randInt(g.s, 0, victim.cards.length - 1);
      const [stolen] = victim.cards.splice(idx, 1);
      if (stolen) actor.cards.push(stolen);
      log(g, `${actor.name} pickpockets a card from ${victim.name}!`, 'card');
      return;
    }
    case 'bargain': {
      const p = g.s.pending;
      if (!p || p.kind !== 'buy' || p.playerId !== actor.id) fail('Play Bargain when deciding whether to buy a property');
      const price = Math.floor((tileDef(p.tile).price ?? 0) / 2);
      if (availableCash(g.s, actor.id) < price) fail('Not enough cash');
      consume();
      transfer(g, actor.id, 'bank', price);
      tileState(g.s, p.tile).owner = actor.id;
      g.s.pending = null;
      log(g, `${actor.name} plays Bargain and buys ${tileDef(p.tile).name} for ${money(price)}!`, 'card');
      return;
    }
    default:
      fail('That card cannot be played now');
  }
}

// ===========================================================================
// Ghosts
// ===========================================================================

function ghostAction(g: Ctx, actor: Player, action: Extract<Action, { type: 'ghostHaunt' | 'ghostNudge' | 'ghostCurse' }>): void {
  if (actor.status !== 'ghost' || !actor.ghost) fail('Only ghosts can do that');
  if (g.s.round < actor.ghost.readyRound) fail(`Your ghost powers recharge in round ${actor.ghost.readyRound}`);
  let targetId: PlayerId;
  let text: string;
  if (action.type === 'ghostHaunt') {
    const tile = action.tile;
    if (!isInt(tile) || !isOwnable(tile)) fail('Pick an owned property');
    const collector = rentCollector(g.s, tile);
    if (!collector || !isActive(findPlayer(g.s, collector))) fail('Pick a property someone collects rent on');
    targetId = collector;
    const rounds = activePlayers(g.s).length;
    if (actor.ghost.lastTargetId === targetId) fail("You can't target the same player twice in a row");
    g.s.effects.push({ id: newId(g, 'e'), kind: 'rentMult', label: `Haunted: ${tileDef(tile).name}`, scope: { kind: 'tile', tile }, mult: 0.5, expiresTurn: g.s.turnNumber + rounds });
    text = `👻 ${actor.name} haunts ${tileDef(tile).name}: its rent is halved for a round.`;
  } else {
    const target = findPlayer(g.s, action.playerId);
    if (!target || !isActive(target)) fail('Pick a player who is still playing');
    targetId = target.id;
    if (actor.ghost.lastTargetId === targetId) fail("You can't target the same player twice in a row");
    if (action.type === 'ghostNudge') {
      if (action.dir !== 1 && action.dir !== -1) fail('Invalid direction');
      if (Math.abs(target.rollMods.nudge + action.dir) > 2) fail('That player is already nudged as far as possible');
      target.rollMods.nudge += action.dir;
      text = `👻 ${actor.name} nudges ${target.name}: their next move is ${action.dir > 0 ? '1 longer' : '1 shorter'}.`;
    } else {
      if (target.rollMods.curse) fail('That player is already cursed');
      target.rollMods.curse = true;
      text = `👻 ${actor.name} curses ${target.name}: their next roll will be re-rolled.`;
    }
  }
  actor.ghost.readyRound = g.s.round + GHOST_COOLDOWN_ROUNDS;
  actor.ghost.lastTargetId = targetId;
  log(g, text, 'ghost');
}

// ===========================================================================
// Bankruptcy
// ===========================================================================

function declareBankruptcy(g: Ctx, actor: Player): void {
  const debts = g.s.debts.filter((d) => d.debtorId === actor.id);
  if (debts.length === 0) fail('You can only declare bankruptcy while in debt');
  goBankrupt(g, actor);
}

/** A player who leaves (or is voted out) mid-game: their assets go to the bank and they don't come back as a ghost. */
function forfeit(g: Ctx, p: Player): void {
  goBankrupt(g, p, true);
}

/**
 * Everything the bankrupt player owns goes to the bank. In return the bank pays
 * every active player they owed the full amount of that debt.
 */
function goBankrupt(g: Ctx, p: Player, leaving = false): void {
  for (const debt of g.s.debts) {
    if (debt.debtorId !== p.id || debt.creditor === 'bank') continue;
    const creditor = findPlayer(g.s, debt.creditor);
    if (!creditor || !isActive(creditor)) continue;
    creditor.cash += debt.amount;
    log(g, `The bank pays ${creditor.name} the ${money(debt.amount)} ${p.name} owed them (${debt.reason}).`, 'money');
  }
  g.s.debts = g.s.debts.filter((d) => d.debtorId !== p.id);
  g.s.trades = g.s.trades.filter((t) => t.fromId !== p.id && t.toId !== p.id);

  // Auctions involving the bankrupt player are cancelled.
  const a = g.s.auction;
  if (a && (a.sellerId === p.id || a.highBidderId === p.id)) {
    g.s.auction = null;
    log(g, `The auction for ${tileDef(a.tile).name} is cancelled.`, 'auction');
  }

  for (const lease of g.s.leases.slice()) {
    if (lease.status === 'offered') {
      if (lease.ownerId === p.id || lease.tenantId === p.id) g.s.leases = g.s.leases.filter((l) => l.id !== lease.id);
      continue;
    }
    if (lease.tenantId === p.id || lease.ownerId === p.id) endLease(g, lease);
  }

  // Sell buildings and shares back to the bank.
  g.s.tiles.forEach((t, i) => {
    if (t.owner === p.id && t.level > 0) {
      p.cash += t.level * demolishRefund(i);
      t.level = 0;
    }
  });
  p.cash += p.shares * g.s.stock.price;
  p.shares = 0;

  g.s.tiles.forEach((t) => {
    if (t.owner !== p.id) return;
    t.owner = null;
    t.mortgaged = false;
    t.level = 0;
    t.leaseId = null;
  });
  p.cash = 0;
  p.cards = [];
  p.jailed = false;
  p.jailTurns = 0;
  p.rollMods = { nudge: 0, curse: false };
  p.status = 'ghost';
  g.s.bankruptCount += 1;
  p.bankruptOrder = g.s.bankruptCount;
  p.ghost = { readyRound: g.s.round + 1, lastTargetId: null };

  const pend = g.s.pending;
  if (pend && pendingInvolves(pend, p.id)) g.s.pending = null;

  if (leaving) log(g, `${p.name}'s properties go back to the bank.`, 'danger');
  else log(g, `💀 ${p.name} is bankrupt. Their properties go back to the bank. They return as a ghost!`, 'danger');
}

function pendingInvolves(p: Pending, playerId: PlayerId): boolean {
  if (p.playerId === playerId) return true;
  if (p.kind === 'reaction') {
    const c = p.context;
    if (c.kind === 'rent') return c.payerId === playerId || c.collectorId === playerId;
    if (c.kind === 'tax') return c.payerId === playerId;
  }
  return false;
}

// ===========================================================================
// Timers and auto-play
// ===========================================================================

/** Humans who can vote to give `afkId` more time: connected, still at the table, not the AFK player. */
export function afkVoters(state: GameState, afkId: PlayerId): Player[] {
  return state.players.filter((p) => !p.isBot && p.connected && p.status !== 'left' && p.id !== afkId);
}

/** Votes needed to add time: a majority of the voters. */
export function afkVotesNeeded(state: GameState, afkId: PlayerId): number {
  return Math.floor(afkVoters(state, afkId).length / 2) + 1;
}

function voteAfkTime(g: Ctx, actor: Player): void {
  const dl = g.s.deadline;
  const target = dl ? findPlayer(g.s, dl.playerId) : undefined;
  if (!dl || !target || target.connected || !target.afk || target.isBot) fail('Nobody is waiting to reconnect right now');
  if (target.id === actor.id) fail("You can't vote for yourself");
  if (actor.isBot || !actor.connected || actor.status === 'left') fail('You cannot vote');
  const afk = target.afk;
  if (afk.extensions >= AFK_MAX_EXTENSIONS) fail(`${target.name} already got ${AFK_MAX_EXTENSIONS} extensions`);
  if (afk.votes.includes(actor.id)) fail('You already voted');
  afk.votes.push(actor.id);
  const needed = afkVotesNeeded(g.s, target.id);
  if (afk.votes.length < needed) {
    log(g, `${actor.name} voted to give ${target.name} more time (${afk.votes.length}/${needed}).`, 'system');
    return;
  }
  afk.extensions += 1;
  afk.votes = [];
  dl.at += AFK_EXTENSION_MS;
  log(g, `The table gave ${target.name} ${AFK_EXTENSION_MS / 1000} more seconds to reconnect.`, 'system');
}

function refreshDeadline(g: Ctx): void {
  if (g.s.phase !== 'playing') {
    g.s.deadline = null;
    return;
  }
  let actorId: PlayerId | null = null;
  let key = '';
  let fixed: number | null = null;
  if (g.s.pending) {
    actorId = g.s.pending.playerId;
    key = `p:${g.s.pending.id}`;
    if (g.s.pending.kind === 'reaction') fixed = REACTION_TIMEOUT_MS;
  } else if (g.s.auction) {
    actorId = null;
  } else if (g.s.debts.length > 0) {
    const d = g.s.debts[0] as Debt;
    actorId = d.debtorId;
    key = `d:${d.id}`;
  } else {
    actorId = g.s.turn.playerId;
    key = `t:${g.s.turnNumber}:${g.s.turn.stage}:${g.s.turn.doublesCount}:${g.s.turn.lastDice?.join('') ?? ''}`;
  }
  const actor = actorId ? findPlayer(g.s, actorId) : undefined;
  if (!actor) {
    g.s.deadline = null;
    return;
  }
  let duration: number | null;
  let mode: string;
  if (fixed !== null) {
    duration = fixed;
    mode = 'r';
  } else if (actor.isBot) {
    duration = BOT_SAFETY_TIMEOUT_MS;
    mode = 'b';
  } else if (!actor.connected) {
    const firstWait = actor.afk !== null && !actor.afk.graceUsed;
    duration = firstWait ? AFK_GRACE_MS : DISCONNECTED_TIMEOUT_MS;
    mode = firstWait ? 'g' : 'x';
  } else if (g.s.settings.turnTimer > 0) {
    duration = g.s.settings.turnTimer * 1000;
    mode = 'c';
  } else {
    duration = null;
    mode = 'n';
  }
  const fullKey = `${key}|${mode}`;
  if (duration === null) {
    g.s.deadline = null;
    return;
  }
  if (g.s.deadline && g.s.deadline.key === fullKey && g.s.deadline.playerId === actor.id) return;
  g.s.deadline = { at: g.now + duration, playerId: actor.id, key: fullKey };
  // Votes to add time belong to one decision.
  if (actor.afk) actor.afk.votes = [];
}

/**
 * Auto-play one safe step for a player whose timer ran out. Keeps their game
 * moving without making big decisions for them.
 */
function autoPlay(g: Ctx, playerId: PlayerId): void {
  const p = findPlayer(g.s, playerId);
  if (!p) {
    g.s.deadline = null;
    return;
  }
  const pend = g.s.pending;
  const tryDo = (action: Action): boolean => {
    const snapshot = structuredClone(g.s);
    try {
      dispatch(g, getPlayer(g.s, playerId), action);
      return true;
    } catch (err) {
      if (!(err instanceof GameError)) throw err;
      g.s = snapshot;
      return false;
    }
  };

  if (pend && pend.playerId === playerId) {
    switch (pend.kind) {
      case 'buy':
        tryDo({ type: 'declineBuy' });
        return;
      case 'eventChoice': {
        const event = getEvent(pend.eventId);
        const options = event.options ?? [];
        // Prefer the last available option (the "safe" one, by convention), else any.
        for (let i = options.length - 1; i >= 0; i--) if (tryDo({ type: 'chooseEventOption', option: i })) return;
        g.s.pending = null;
        return;
      }
      case 'blackMarket':
        tryDo({ type: 'blackMarketSkip' });
        return;
      case 'casino':
        tryDo({ type: 'casinoSkip' });
        return;
      case 'stock':
        tryDo({ type: 'stockDone' });
        return;
      case 'diceChoice':
        tryDo({ type: 'chooseDice', index: 0 });
        return;
      case 'reaction':
        tryDo({ type: 'reactionRespond', use: false });
        return;
      case 'leaseBuyout':
        tryDo({ type: 'leaseBuyoutRespond', buy: false });
        return;
    }
  }

  if (g.s.debts.some((d) => d.debtorId === playerId)) {
    // Sell things one step at a time until the debts are paid, or go bankrupt.
    for (let i = 0; i < 200; i++) {
      if (!autoLiquidateStep(g, playerId, tryDo)) {
        tryDo({ type: 'declareBankruptcy' });
        return;
      }
      settle(g);
      if (!g.s.debts.some((d) => d.debtorId === playerId)) return;
    }
    tryDo({ type: 'declareBankruptcy' });
    return;
  }

  if (g.s.turn.playerId === playerId && !g.s.pending && !g.s.auction && g.s.debts.length === 0) {
    if (g.s.turn.stage === 'preRoll') {
      if (!tryDo({ type: 'roll' })) g.s.deadline = null;
      return;
    }
    if (g.s.turn.stage === 'postRoll') {
      if (!tryDo({ type: 'endTurn' })) g.s.deadline = null;
      return;
    }
  }
  // Nothing sensible to do: drop the deadline so we do not spin.
  g.s.deadline = null;
}

/**
 * Raise cash for a debtor one step at a time. Returns false when nothing is
 * left to sell (the caller then declares bankruptcy).
 */
export function liquidationStep(state: GameState, playerId: PlayerId): Action | null {
  const p = getPlayer(state, playerId);
  if (p.shares > 0) return { type: 'stockSell', shares: p.shares };
  const owned = state.tiles.map((t, i) => ({ t, i })).filter(({ t }) => t.owner === playerId);
  // Demolish: cheapest buildings first.
  const demolishable = owned.filter(({ i }) => demolishBlocker(state, playerId, i) === null).sort((a, b) => (tileDef(a.i).houseCost ?? 0) - (tileDef(b.i).houseCost ?? 0));
  if (demolishable[0]) return { type: 'demolish', tile: demolishable[0].i };
  // Mortgage: cheapest properties first.
  const mortgageable = owned.filter(({ i }) => mortgageBlocker(state, playerId, i) === null).sort((a, b) => (tileDef(a.i).price ?? 0) - (tileDef(b.i).price ?? 0));
  if (mortgageable[0]) return { type: 'mortgage', tile: mortgageable[0].i };
  // Sell mortgaged properties to the bank for what's left of their value.
  const sellable = owned.filter(({ i }) => transferBlocker(state, playerId, i) === null && bankSellValue(state, i) > 0);
  if (sellable[0]) return { type: 'sellToBank', tile: sellable[0].i };
  return null;
}

function autoLiquidateStep(g: Ctx, playerId: PlayerId, tryDo: (a: Action) => boolean): boolean {
  for (let i = 0; i < 5; i++) {
    const step = liquidationStep(g.s, playerId);
    if (!step) return false;
    if (tryDo(step)) return true;
  }
  return false;
}
