import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import {
  DEFAULT_SETTINGS,
  KICK_COOLDOWN_MS,
  KICK_VOTE_MS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  PLAYER_COLORS,
  SETTING_OPTIONS,
  applyAction,
  applySystemAction,
  botAction,
  createGame,
  nextWakeTime,
  tick,
  viewFor,
  type Action,
  type BotLevel,
  type ChatMessage,
  type GameSettings,
  type GameState,
  type KickVoteInfo,
  type PlayerId,
  type RemovedReason,
  type RoomInfo,
  type RoomPhase,
} from '@brokedown/shared';
import type { Clock } from './clock.js';

export interface Seat {
  id: PlayerId;
  name: string;
  color: string;
  isBot: boolean;
  botLevel: BotLevel | null;
  /** Secret for rejoining. null for bots. */
  token: string | null;
  socketId: string | null;
  /** When the seat lost its connection (lobby seats are freed after a grace period). */
  disconnectedAt: number | null;
}

/** What a room needs from the outside world to talk to clients. */
export interface RoomTransport {
  emitTo(socketId: string, event: string, payload: unknown): void;
  /** Detach a socket from the room (after kick/replace). */
  evict(socketId: string, reason: RemovedReason): void;
}

export interface RoomOptions {
  clock: Clock;
  /** Range of bot "thinking" delays in (virtual) ms. */
  botDelay: [number, number];
  /** Bid delay range for bots during auctions. */
  botBidDelay: [number, number];
  /** How long a disconnected lobby seat is kept before it is freed. */
  lobbySeatGraceMs: number;
  onEmpty: (room: Room) => void;
}

export class RoomError extends Error {}

const CHAT_HISTORY = 100;

function sameSecret(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export class Room {
  phase: RoomPhase = 'lobby';
  hostId: PlayerId = '';
  seats: Seat[] = [];
  settings: GameSettings = { ...DEFAULT_SETTINGS };
  game: GameState | null = null;
  chat: ChatMessage[] = [];
  lastActivity: number;
  private chatSerial = 0;
  private seatSerial = 0;
  private wakeTimer: NodeJS.Timeout | null = null;
  private botTimer: NodeJS.Timeout | null = null;
  private graceTimer: NodeJS.Timeout | null = null;
  private closed = false;
  private kickVote: Omit<KickVoteInfo, 'needed'> | null = null;
  private kickTimer: NodeJS.Timeout | null = null;
  /** Player id -> time until which nobody can start a new kick vote against them. */
  private kickCooldown = new Map<PlayerId, number>();

  constructor(
    readonly code: string,
    private readonly transport: RoomTransport,
    private readonly opts: RoomOptions,
  ) {
    this.lastActivity = opts.clock.now();
  }

  // -------------------------------------------------------------------------
  // Seats
  // -------------------------------------------------------------------------

  private nextColor(): string {
    const used = new Set(this.seats.map((s) => s.color));
    return PLAYER_COLORS.find((c) => !used.has(c)) ?? PLAYER_COLORS[0];
  }

  private uniqueName(name: string, exceptId?: PlayerId): string {
    const taken = new Set(this.seats.filter((s) => s.id !== exceptId).map((s) => s.name.toLowerCase()));
    if (!taken.has(name.toLowerCase())) return name;
    for (let i = 2; i < 100; i++) {
      const candidate = `${name.slice(0, 17)} ${i}`;
      if (!taken.has(candidate.toLowerCase())) return candidate;
    }
    return `${name.slice(0, 14)} ${randomInt(1000, 9999)}`;
  }

  private newSeatId(): PlayerId {
    this.seatSerial += 1;
    return `s${this.seatSerial}-${randomBytes(3).toString('hex')}`;
  }

  seat(id: PlayerId): Seat | undefined {
    return this.seats.find((s) => s.id === id);
  }

  humans(): Seat[] {
    return this.seats.filter((s) => !s.isBot);
  }

  connectedHumans(): Seat[] {
    return this.seats.filter((s) => !s.isBot && s.socketId !== null);
  }

  addHuman(name: string): Seat {
    if (this.phase !== 'lobby') throw new RoomError('This game has already started');
    if (this.seats.length >= MAX_PLAYERS) throw new RoomError('This room is full');
    const seat: Seat = {
      id: this.newSeatId(),
      name: this.uniqueName(name),
      color: this.nextColor(),
      isBot: false,
      botLevel: null,
      token: randomBytes(24).toString('base64url'),
      socketId: null,
      disconnectedAt: null,
    };
    this.seats.push(seat);
    if (!this.hostId) this.hostId = seat.id;
    this.systemChat(`${seat.name} joined.`);
    this.touch();
    return seat;
  }

  findByToken(token: string): Seat | undefined {
    return this.seats.find((s) => s.token !== null && sameSecret(s.token, token));
  }

  /** Connect a socket to a seat, replacing any older connection of that seat. */
  attach(seat: Seat, socketId: string): void {
    if (seat.socketId && seat.socketId !== socketId) this.transport.evict(seat.socketId, 'replaced');
    const wasDisconnected = seat.socketId === null;
    seat.socketId = socketId;
    seat.disconnectedAt = null;
    if (this.game && wasDisconnected) this.applySystem({ type: 'setConnected', playerId: seat.id, connected: true });
    this.touch();
    this.broadcastRoom();
    this.transport.emitTo(socketId, 'chat:history', this.chat);
    if (this.game) this.sendGame(seat);
  }

  /** Called when a socket disconnects. */
  detach(socketId: string): void {
    const seat = this.seats.find((s) => s.socketId === socketId);
    if (!seat) return;
    seat.socketId = null;
    seat.disconnectedAt = this.opts.clock.now();
    if (this.game && this.phase === 'playing') this.applySystem({ type: 'setConnected', playerId: seat.id, connected: false });
    if (this.phase === 'lobby') this.scheduleGraceSweep();
    this.broadcastRoom();
    this.checkEmpty();
  }

  addBot(byId: PlayerId, level: BotLevel): Seat {
    this.requireHost(byId);
    if (this.phase !== 'lobby') throw new RoomError('Bots can only be added in the lobby');
    if (this.seats.length >= MAX_PLAYERS) throw new RoomError('This room is full');
    const botNames = ['Atlas', 'Nova', 'Echo', 'Orbit', 'Pixel', 'Rook', 'Sable', 'Zephyr'];
    // Prefer a bot name nobody at the table has yet, so two bots aren't both "Atlas".
    const used = new Set(this.seats.map((s) => s.name.toLowerCase()));
    const free = botNames.filter((n) => !used.has(`${n} (bot)`.toLowerCase()));
    const pool = free.length > 0 ? free : botNames;
    const name = this.uniqueName(`${pool[randomInt(0, pool.length)]} (bot)`);
    const seat: Seat = { id: this.newSeatId(), name, color: this.nextColor(), isBot: true, botLevel: level, token: null, socketId: null, disconnectedAt: null };
    this.seats.push(seat);
    this.touch();
    this.broadcastRoom();
    return seat;
  }

  removeSeat(byId: PlayerId, targetId: PlayerId): void {
    this.requireHost(byId);
    if (this.phase !== 'lobby') throw new RoomError('Players can only be removed in the lobby');
    if (targetId === byId) throw new RoomError('Use Leave to leave the room');
    const target = this.seat(targetId);
    if (!target) throw new RoomError('That player is not in this room');
    this.dropSeat(target, 'kicked');
    this.systemChat(target.isBot ? `${target.name} was removed.` : `${target.name} was removed by the host.`);
    this.broadcastRoom();
  }

  setProfile(id: PlayerId, name: string | undefined, color: string | undefined): void {
    const seat = this.seat(id);
    if (!seat) throw new RoomError('You are not in this room');
    if (this.phase !== 'lobby') throw new RoomError('You can only change your profile in the lobby');
    if (name !== undefined) {
      if (!name) throw new RoomError('Pick a name');
      seat.name = this.uniqueName(name, id);
    }
    if (color !== undefined) {
      if (!(PLAYER_COLORS as readonly string[]).includes(color)) throw new RoomError('Pick one of the available colors');
      if (this.seats.some((s) => s.id !== id && s.color === color)) throw new RoomError('That color is taken');
      seat.color = color;
    }
    this.touch();
    this.broadcastRoom();
  }

  updateSettings(byId: PlayerId, patch: Partial<GameSettings>): void {
    this.requireHost(byId);
    if (this.phase !== 'lobby') throw new RoomError('Settings can only be changed in the lobby');
    const next = { ...this.settings };
    if (patch.startingCash !== undefined) {
      if (!(SETTING_OPTIONS.startingCash as readonly number[]).includes(patch.startingCash)) throw new RoomError('Invalid starting cash');
      next.startingCash = patch.startingCash;
    }
    if (patch.maxRounds !== undefined) {
      if (!(SETTING_OPTIONS.maxRounds as readonly number[]).includes(patch.maxRounds)) throw new RoomError('Invalid round limit');
      next.maxRounds = patch.maxRounds;
    }
    if (patch.turnTimer !== undefined) {
      if (!(SETTING_OPTIONS.turnTimer as readonly number[]).includes(patch.turnTimer)) throw new RoomError('Invalid turn timer');
      next.turnTimer = patch.turnTimer;
    }
    if (patch.auctions !== undefined) next.auctions = !!patch.auctions;
    this.settings = next;
    this.touch();
    this.broadcastRoom();
  }

  private requireHost(id: PlayerId): void {
    if (id !== this.hostId) throw new RoomError('Only the host can do that');
  }

  /** Remove a seat entirely (lobby only). */
  private dropSeat(seat: Seat, reason: RemovedReason): void {
    this.seats = this.seats.filter((s) => s.id !== seat.id);
    if (seat.socketId) this.transport.evict(seat.socketId, reason);
    seat.socketId = null;
    if (seat.id === this.hostId) {
      const next = this.seats.find((s) => !s.isBot && s.socketId) ?? this.seats.find((s) => !s.isBot);
      this.hostId = next?.id ?? '';
      if (next) this.systemChat(`${next.name} is now the host.`);
    }
    this.checkEmpty();
  }

  /** A player leaves on purpose. */
  leave(id: PlayerId): void {
    const seat = this.seat(id);
    if (!seat) throw new RoomError('You are not in this room');
    if (this.phase === 'lobby' || this.phase === 'ended') {
      this.systemChat(`${seat.name} left.`);
      this.dropSeat(seat, 'closed');
      this.broadcastRoom();
      return;
    }
    this.forfeitSeat(seat, 'closed');
  }

  /**
   * Take a player out of a running game: they forfeit (properties back to the bank)
   * and their rejoin link stops working. The seat stays so the standings still show them.
   */
  private forfeitSeat(seat: Seat, reason: RemovedReason): void {
    const socketId = seat.socketId;
    seat.socketId = null;
    seat.token = null;
    if (socketId) this.transport.evict(socketId, reason);
    if (this.kickVote?.targetId === seat.id) this.clearKickVote();
    this.applySystem({ type: 'leave', playerId: seat.id });
    if (seat.id === this.hostId) {
      const next = this.connectedHumans()[0];
      if (next) {
        this.hostId = next.id;
        this.systemChat(`${next.name} is now the host.`);
      }
    }
    this.broadcastRoom();
    this.checkEmpty();
  }

  // -------------------------------------------------------------------------
  // Vote-kick
  // -------------------------------------------------------------------------

  /** Humans who can vote on kicking `targetId`: connected, still in the game, not the target. */
  private kickVoters(targetId: PlayerId): Seat[] {
    return this.connectedHumans().filter((s) => s.id !== targetId && s.token !== null && this.gamePlayer(s.id)?.status !== 'left');
  }

  /** A majority of the voters, and at least 2 votes unless the target has dropped out. */
  private kickVotesNeeded(targetId: PlayerId): number {
    const target = this.seat(targetId);
    const majority = Math.floor(this.kickVoters(targetId).length / 2) + 1;
    return target?.socketId ? Math.max(2, majority) : majority;
  }

  private gamePlayer(id: PlayerId) {
    return this.game?.players.find((p) => p.id === id);
  }

  voteKick(voterId: PlayerId, targetId: PlayerId): void {
    if (this.phase !== 'playing' || !this.game) throw new RoomError('You can only vote to kick during a game');
    const voter = this.seat(voterId);
    const target = this.seat(targetId);
    if (!voter || !this.kickVoters(targetId).some((s) => s.id === voterId)) throw new RoomError('You cannot vote right now');
    if (!target || target.isBot) throw new RoomError('Only human players can be kicked');
    if (this.gamePlayer(targetId)?.status === 'left' || target.token === null) throw new RoomError('That player has already left');
    const now = this.opts.clock.now();
    if (this.kickVote && this.kickVote.targetId !== targetId) throw new RoomError('Another kick vote is already running');
    if (!this.kickVote) {
      const until = this.kickCooldown.get(targetId) ?? 0;
      if (now < until) throw new RoomError(`A vote to kick ${target.name} just failed. Try again in ${Math.ceil((until - now) / 1000)}s`);
      if (this.kickVoters(targetId).length < this.kickVotesNeeded(targetId)) throw new RoomError(`Not enough players online to kick ${target.name} while they are connected`);
      this.kickVote = { targetId, startedBy: voterId, votes: [voterId], endsAt: now + KICK_VOTE_MS };
      this.kickTimer = this.opts.clock.setTimeout(() => this.expireKickVote(), KICK_VOTE_MS);
      this.systemChat(`${voter.name} started a vote to kick ${target.name}.`);
    } else {
      if (this.kickVote.votes.includes(voterId)) throw new RoomError('You already voted');
      this.kickVote.votes.push(voterId);
    }
    this.touch();
    if (this.kickVote.votes.length >= this.kickVotesNeeded(targetId)) {
      this.systemChat(`${target.name} was removed from the game by vote.`);
      this.clearKickVote();
      this.forfeitSeat(target, 'votedOut');
      return;
    }
    this.broadcastRoom();
  }

  private expireKickVote(): void {
    this.kickTimer = null;
    if (this.closed || !this.kickVote) return;
    const target = this.seat(this.kickVote.targetId);
    this.kickCooldown.set(this.kickVote.targetId, this.opts.clock.now() + KICK_COOLDOWN_MS);
    this.kickVote = null;
    if (target) this.systemChat(`The vote to kick ${target.name} failed.`);
    this.broadcastRoom();
  }

  private clearKickVote(): void {
    this.opts.clock.clearTimeout(this.kickTimer);
    this.kickTimer = null;
    this.kickVote = null;
  }

  private scheduleGraceSweep(): void {
    this.opts.clock.clearTimeout(this.graceTimer);
    this.graceTimer = this.opts.clock.setTimeout(() => {
      this.graceTimer = null;
      if (this.closed || this.phase !== 'lobby') return;
      const now = this.opts.clock.now();
      let changed = false;
      for (const seat of this.seats.slice()) {
        if (!seat.isBot && seat.socketId === null && seat.disconnectedAt !== null && now - seat.disconnectedAt >= this.opts.lobbySeatGraceMs) {
          this.systemChat(`${seat.name} disconnected.`);
          this.dropSeat(seat, 'closed');
          changed = true;
        }
      }
      if (changed) this.broadcastRoom();
      if (this.seats.some((s) => !s.isBot && s.socketId === null)) this.scheduleGraceSweep();
    }, this.opts.lobbySeatGraceMs + 50);
  }

  private checkEmpty(): void {
    if (this.closed) return;
    if (this.humans().length === 0) this.opts.onEmpty(this);
  }

  // -------------------------------------------------------------------------
  // Game
  // -------------------------------------------------------------------------

  start(byId: PlayerId): void {
    this.requireHost(byId);
    if (this.phase !== 'lobby') throw new RoomError('The game has already started');
    if (this.seats.length < MIN_PLAYERS) throw new RoomError(`You need at least ${MIN_PLAYERS} players`);
    const offline = this.seats.filter((s) => !s.isBot && !s.socketId);
    if (offline.length > 0) throw new RoomError(`Waiting for ${offline.map((s) => s.name).join(', ')} to reconnect`);
    const now = this.opts.clock.now();
    this.game = createGame({
      id: this.code,
      players: this.seats.map((s) => ({ id: s.id, name: s.name, color: s.color, isBot: s.isBot, ...(s.botLevel ? { botLevel: s.botLevel } : {}) })),
      settings: this.settings,
      seed: randomInt(0, 2 ** 31),
      now,
    });
    this.phase = 'playing';
    this.systemChat('The game has started. Good luck!');
    this.touch();
    this.afterGameChange();
    this.broadcastRoom();
  }

  act(id: PlayerId, action: Action): void {
    if (!this.game || this.phase !== 'playing') throw new RoomError('The game is not running');
    const result = applyAction(this.game, id, action, this.opts.clock.now());
    if (!result.ok) throw new RoomError(result.error);
    this.game = result.state;
    this.touch();
    this.afterGameChange();
  }

  rematch(byId: PlayerId): void {
    this.requireHost(byId);
    if (this.phase !== 'ended') throw new RoomError('The game is not over yet');
    this.stopTimers();
    this.game = null;
    this.phase = 'lobby';
    // Players who left or lost their connection give up their seat.
    for (const seat of this.seats.slice()) {
      if (!seat.isBot && (!seat.socketId || !seat.token)) this.dropSeat(seat, 'closed');
    }
    this.systemChat('Back to the lobby for a rematch.');
    this.touch();
    this.broadcastRoom();
  }

  private applySystem(action: Parameters<typeof applySystemAction>[1]): void {
    if (!this.game) return;
    const result = applySystemAction(this.game, action, this.opts.clock.now());
    if (result.ok) {
      this.game = result.state;
      this.afterGameChange();
    }
  }

  /** Broadcast the new state and re-arm the timers. */
  private afterGameChange(): void {
    const game = this.game;
    if (!game) return;
    if (game.phase === 'ended' && this.phase === 'playing') {
      this.phase = 'ended';
      this.clearKickVote();
      this.systemChat('The game is over.');
      this.broadcastRoom();
    }
    this.broadcastGame();
    this.armWake();
    this.armBots();
  }

  private armWake(): void {
    this.opts.clock.clearTimeout(this.wakeTimer);
    this.wakeTimer = null;
    if (!this.game || this.closed) return;
    const wake = nextWakeTime(this.game);
    if (wake === null) return;
    this.wakeTimer = this.opts.clock.setTimeout(() => {
      this.wakeTimer = null;
      if (!this.game || this.closed) return;
      const next = tick(this.game, this.opts.clock.now());
      if (next !== this.game) {
        this.game = next;
        this.afterGameChange();
      } else {
        // Woke slightly early: try again shortly.
        this.armWake();
      }
    }, wake - this.opts.clock.now() + 5);
  }

  private armBots(): void {
    this.opts.clock.clearTimeout(this.botTimer);
    this.botTimer = null;
    const game = this.game;
    if (!game || game.phase !== 'playing' || this.closed) return;
    const bot = this.seats.find((s) => s.isBot && botAction(game, s.id) !== null);
    if (!bot) return;
    const [min, max] = game.auction ? this.opts.botBidDelay : this.opts.botDelay;
    const delay = min + randomInt(0, Math.max(1, max - min));
    this.botTimer = this.opts.clock.setTimeout(() => {
      this.botTimer = null;
      if (!this.game || this.closed) return;
      // Decide again with the latest state: things may have changed while "thinking".
      const action = botAction(this.game, bot.id);
      if (action) {
        const result = applyAction(this.game, bot.id, action, this.opts.clock.now());
        if (result.ok) {
          this.game = result.state;
          this.afterGameChange();
          return;
        }
      }
      this.armBots();
    }, delay);
  }

  private stopTimers(): void {
    this.opts.clock.clearTimeout(this.wakeTimer);
    this.opts.clock.clearTimeout(this.botTimer);
    this.wakeTimer = null;
    this.botTimer = null;
  }

  close(): void {
    this.closed = true;
    this.stopTimers();
    this.clearKickVote();
    this.opts.clock.clearTimeout(this.graceTimer);
    for (const seat of this.seats) if (seat.socketId) this.transport.evict(seat.socketId, 'closed');
  }

  // -------------------------------------------------------------------------
  // Chat and broadcasting
  // -------------------------------------------------------------------------

  chatFrom(id: PlayerId, text: string): void {
    const seat = this.seat(id);
    if (!seat || !seat.token) throw new RoomError('You are not in this room');
    if (!text) throw new RoomError('Message is empty');
    this.pushChat({ playerId: seat.id, name: seat.name, color: seat.color, text });
  }

  private systemChat(text: string): void {
    this.pushChat({ playerId: null, name: 'BrokeDown', color: '#94a3b8', text });
  }

  private pushChat(msg: Omit<ChatMessage, 'id' | 'at'>): void {
    this.chatSerial += 1;
    const full: ChatMessage = { ...msg, id: this.chatSerial, at: this.opts.clock.now() };
    this.chat.push(full);
    if (this.chat.length > CHAT_HISTORY) this.chat.splice(0, this.chat.length - CHAT_HISTORY);
    for (const s of this.seats) if (s.socketId) this.transport.emitTo(s.socketId, 'chat:message', full);
  }

  roomInfo(forId: PlayerId): RoomInfo {
    return {
      code: this.code,
      phase: this.phase,
      hostId: this.hostId,
      settings: { ...this.settings },
      you: forId,
      kickVote: this.kickVote && this.phase === 'playing' ? { ...this.kickVote, votes: [...this.kickVote.votes], needed: this.kickVotesNeeded(this.kickVote.targetId) } : null,
      seats: this.seats.map((s) => ({
        id: s.id,
        name: s.name,
        color: s.color,
        isBot: s.isBot,
        botLevel: s.botLevel,
        isHost: s.id === this.hostId,
        connected: s.isBot || s.socketId !== null,
      })),
    };
  }

  broadcastRoom(): void {
    for (const s of this.seats) if (s.socketId) this.transport.emitTo(s.socketId, 'room:update', this.roomInfo(s.id));
  }

  private sendGame(seat: Seat): void {
    if (!this.game || !seat.socketId) return;
    this.transport.emitTo(seat.socketId, 'game:update', { view: viewFor(this.game, seat.id), serverNow: this.opts.clock.now() });
  }

  private broadcastGame(): void {
    for (const s of this.seats) this.sendGame(s);
  }

  private touch(): void {
    this.lastActivity = this.opts.clock.now();
  }
}
