import { io as connect, type Socket } from 'socket.io-client';
import type {
  ChatMessage,
  ClientToServerEvents,
  GameUpdate,
  JoinSuccess,
  RemovedReason,
  Result,
  RoomInfo,
  ServerToClientEvents,
} from '@brokedown/shared';
import { scaledClock } from '../src/clock.js';
import { startGameServer, type GameServer, type ServerOptions } from '../src/server.js';

/** Game time runs this many times faster than real time in tests. */
export const SPEED = 40;

export async function startTestServer(overrides: ServerOptions = {}): Promise<GameServer> {
  return startGameServer({
    clock: scaledClock(SPEED),
    botDelay: [20, 60],
    botBidDelay: [10, 30],
    lobbySeatGraceMs: 4_000,
    host: '127.0.0.1',
    ...overrides,
  });
}

export class TestClient {
  room: RoomInfo | null = null;
  game: GameUpdate | null = null;
  chat: ChatMessage[] = [];
  removed: RemovedReason | null = null;
  join: JoinSuccess | null = null;
  updates = 0;

  private constructor(readonly socket: Socket<ServerToClientEvents, ClientToServerEvents>) {
    socket.on('room:update', (r) => {
      this.room = r;
    });
    socket.on('game:update', (g) => {
      this.game = g;
      this.updates++;
    });
    socket.on('chat:history', (m) => {
      this.chat = m.slice();
    });
    socket.on('chat:message', (m) => {
      this.chat.push(m);
    });
    socket.on('room:removed', ({ reason }) => {
      this.removed = reason;
    });
  }

  static async connect(server: GameServer): Promise<TestClient> {
    const socket = connect(server.url, { transports: ['websocket'], forceNew: true, reconnection: false });
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', reject);
    });
    return new TestClient(socket as Socket<ServerToClientEvents, ClientToServerEvents>);
  }

  /** Emit an event and wait for its acknowledgement. */
  call<R = object>(event: string, payload?: unknown): Promise<Result<R>> {
    return new Promise((resolve) => {
      const emit = this.socket.emit.bind(this.socket) as unknown as (...a: unknown[]) => void;
      if (payload === undefined) emit(event, (res: Result<R>) => resolve(res));
      else emit(event, payload, (res: Result<R>) => resolve(res));
    });
  }

  async ok<R = object>(event: string, payload?: unknown): Promise<R> {
    const res = await this.call<R>(event, payload);
    if (!res.ok) throw new Error(`${event} failed: ${res.error}`);
    return res as unknown as R;
  }

  async create(name: string): Promise<JoinSuccess> {
    this.join = await this.ok<JoinSuccess>('room:create', { name });
    await this.until(() => this.room?.code === this.join?.code);
    return this.join;
  }

  async enter(code: string, name: string): Promise<JoinSuccess> {
    this.join = await this.ok<JoinSuccess>('room:join', { code, name });
    await this.until(() => this.room?.code === this.join?.code);
    return this.join;
  }

  get me(): string {
    if (!this.join) throw new Error('not joined');
    return this.join.playerId;
  }

  async until(cond: () => boolean, timeoutMs = 10_000, label = 'condition'): Promise<void> {
    const start = Date.now();
    while (!cond()) {
      if (Date.now() - start > timeoutMs) throw new Error(`Timed out waiting for ${label}`);
      await new Promise((r) => setTimeout(r, 10));
    }
  }

  close(): void {
    this.socket.disconnect();
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
