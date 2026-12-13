// The messages exchanged between the browser and the server (Socket.IO events).
// Both sides import these types, so a mismatch is a compile error.

import type { GameView } from './view.js';
import type { Action, BotLevel, GameSettings, PlayerId } from './types.js';

export const MAX_PLAYERS = 6;
export const MIN_PLAYERS = 2;
export const NAME_MAX_LENGTH = 20;
export const CHAT_MAX_LENGTH = 200;
export const ROOM_CODE_LENGTH = 6;
/** Characters used in room codes: no 0/O, 1/I/L to avoid confusion. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export const PLAYER_COLORS = ['#ef4444', '#3b82f6', '#22c55e', '#eab308', '#a855f7', '#f97316', '#14b8a6', '#ec4899'] as const;

export const SETTING_OPTIONS = {
  startingCash: [1000, 1500, 2000, 2500, 3000],
  maxRounds: [15, 20, 30, 0],
  turnTimer: [0, 30, 60, 90],
} as const;

export type RoomPhase = 'lobby' | 'playing' | 'ended';

export interface SeatInfo {
  id: PlayerId;
  name: string;
  color: string;
  isBot: boolean;
  botLevel: BotLevel | null;
  isHost: boolean;
  connected: boolean;
}

/** How long a vote to kick a player stays open. */
export const KICK_VOTE_MS = 60_000;
/** After a failed kick vote, nobody can start another against that player for this long. */
export const KICK_COOLDOWN_MS = 180_000;

/** An open vote to remove a player from a running game. */
export interface KickVoteInfo {
  targetId: PlayerId;
  startedBy: PlayerId;
  votes: PlayerId[];
  /** Votes needed to kick: a majority of connected humans, and at least 2 if the target is connected. */
  needed: number;
  endsAt: number;
}

export interface RoomInfo {
  code: string;
  phase: RoomPhase;
  hostId: PlayerId;
  seats: SeatInfo[];
  settings: GameSettings;
  /** The seat of the person receiving this message. */
  you: PlayerId;
  kickVote: KickVoteInfo | null;
}

export interface ChatMessage {
  id: number;
  at: number;
  /** null for system messages. */
  playerId: PlayerId | null;
  name: string;
  color: string;
  text: string;
}

export interface GameUpdate {
  view: GameView;
  /** Server clock when sent, so clients can show accurate countdowns despite clock skew. */
  serverNow: number;
}

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export interface JoinSuccess {
  code: string;
  playerId: PlayerId;
  /** Secret used to rejoin the same seat after a refresh or disconnect. Keep it private. */
  token: string;
}

/** kicked: the host removed you in the lobby. votedOut: the other players voted you out mid-game. */
export type RemovedReason = 'kicked' | 'votedOut' | 'closed' | 'replaced';

export interface ClientToServerEvents {
  'room:create': (payload: { name: string }, ack: (res: Result<JoinSuccess>) => void) => void;
  'room:join': (payload: { code: string; name: string }, ack: (res: Result<JoinSuccess>) => void) => void;
  'room:rejoin': (payload: { code: string; token: string }, ack: (res: Result<JoinSuccess>) => void) => void;
  'room:leave': (ack: (res: Result) => void) => void;
  'room:rematch': (ack: (res: Result) => void) => void;
  'lobby:settings': (payload: Partial<GameSettings>, ack: (res: Result) => void) => void;
  'lobby:addBot': (payload: { level: BotLevel }, ack: (res: Result) => void) => void;
  'lobby:removeSeat': (payload: { playerId: PlayerId }, ack: (res: Result) => void) => void;
  'lobby:profile': (payload: { name?: string; color?: string }, ack: (res: Result) => void) => void;
  'lobby:start': (ack: (res: Result) => void) => void;
  /** Start a vote to kick a player mid-game, or add your vote to the open one. */
  'game:voteKick': (payload: { playerId: PlayerId }, ack: (res: Result) => void) => void;
  'game:action': (payload: { action: Action }, ack: (res: Result) => void) => void;
  'chat:send': (payload: { text: string }, ack: (res: Result) => void) => void;
}

export interface ServerToClientEvents {
  'room:update': (room: RoomInfo) => void;
  'room:removed': (payload: { reason: RemovedReason }) => void;
  'game:update': (update: GameUpdate) => void;
  'chat:history': (messages: ChatMessage[]) => void;
  'chat:message': (message: ChatMessage) => void;
}

/** Trim, collapse whitespace and strip control characters from a display name. */
export function cleanName(raw: string): string {
  return raw
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_MAX_LENGTH);
}

export function cleanChat(raw: string): string {
  return raw
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, CHAT_MAX_LENGTH);
}

export function normalizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, ROOM_CODE_LENGTH);
}
