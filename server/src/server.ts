import { randomInt } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer, type Server as HttpServer } from 'node:http';
import path from 'node:path';
import express from 'express';
import { Server, type Socket } from 'socket.io';
import { z } from 'zod';
import {
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  cleanChat,
  cleanName,
  normalizeRoomCode,
  type Action,
  type ClientToServerEvents,
  type JoinSuccess,
  type PlayerId,
  type RemovedReason,
  type Result,
  type ServerToClientEvents,
} from '@brokedown/shared';
import { realClock, type Clock } from './clock.js';
import { TokenBucket, WindowCounter } from './rateLimit.js';
import { Room, RoomError, type RoomTransport } from './room.js';

export interface ServerOptions {
  port?: number;
  host?: string;
  clock?: Clock;
  botDelay?: [number, number];
  botBidDelay?: [number, number];
  lobbySeatGraceMs?: number;
  /** Rooms with no connected humans for this long are deleted. */
  idleRoomMs?: number;
  sweepIntervalMs?: number;
  maxRooms?: number;
  roomsPerIpPerMinute?: number;
  /** Directory with the built client (index.html + assets) to serve, if it exists. */
  clientDir?: string;
  /** Extra allowed origins for cross-origin clients (development). */
  corsOrigins?: string[];
  /** Trust X-Forwarded-For (only when running behind a known proxy). */
  trustProxy?: boolean;
}

interface SocketData {
  roomCode: string | null;
  playerId: PlayerId | null;
  ip: string;
}

type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

export interface GameServer {
  http: HttpServer;
  io: Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
  rooms: Map<string, Room>;
  url: string;
  close(): Promise<void>;
}

const nameSchema = z.string().max(200).transform(cleanName).pipe(z.string().min(1, 'Pick a name'));
const codeSchema = z.string().max(20).transform(normalizeRoomCode).pipe(z.string().length(ROOM_CODE_LENGTH, 'That room code is not valid'));
const schemas = {
  create: z.object({ name: nameSchema }),
  join: z.object({ code: codeSchema, name: nameSchema }),
  rejoin: z.object({ code: codeSchema, token: z.string().min(10).max(100) }),
  settings: z.strictObject({
    startingCash: z.number().int().optional(),
    maxRounds: z.number().int().optional(),
    turnTimer: z.number().int().optional(),
    auctions: z.boolean().optional(),
  }),
  addBot: z.object({ level: z.enum(['easy', 'normal']) }),
  removeSeat: z.object({ playerId: z.string().max(40) }),
  voteKick: z.object({ playerId: z.string().max(40) }),
  profile: z.strictObject({ name: nameSchema.optional(), color: z.string().max(20).optional() }),
  // The engine validates every field of an action; here we only check its basic shape.
  action: z.object({ action: z.looseObject({ type: z.string().max(40) }) }),
  chat: z.object({ text: z.string().max(2000).transform(cleanChat).pipe(z.string().min(1, 'Message is empty')) }),
};

function errorMessage(err: unknown): string {
  if (err instanceof RoomError) return err.message;
  if (err instanceof z.ZodError) return err.issues[0]?.message ?? 'Invalid request';
  return 'Something went wrong';
}

export async function startGameServer(options: ServerOptions = {}): Promise<GameServer> {
  const clock = options.clock ?? realClock;
  const opts = {
    botDelay: options.botDelay ?? ([700, 1400] as [number, number]),
    botBidDelay: options.botBidDelay ?? ([350, 900] as [number, number]),
    lobbySeatGraceMs: options.lobbySeatGraceMs ?? 60_000,
    idleRoomMs: options.idleRoomMs ?? 15 * 60_000,
    sweepIntervalMs: options.sweepIntervalMs ?? 60_000,
    maxRooms: options.maxRooms ?? 1000,
    roomsPerIpPerMinute: options.roomsPerIpPerMinute ?? 10,
  };

  const app = express();
  app.disable('x-powered-by');
  if (options.trustProxy) app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    next();
  });
  app.get('/healthz', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size });
  });
  const clientDir = options.clientDir;
  if (clientDir && existsSync(path.join(clientDir, 'index.html'))) {
    app.use(express.static(clientDir, { index: false, maxAge: '1h' }));
    // Single-page app: every other route serves index.html (e.g. /room/ABC123).
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(clientDir, 'index.html'));
    });
  }

  const http = createServer(app);
  const io = new Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>(http, {
    maxHttpBufferSize: 32 * 1024,
    serveClient: false,
    // Game updates are ~20 KB late in a game and very repetitive; compressing anything
    // over 1 KB cuts them to ~4 KB, which matters on slow or far-away connections.
    perMessageDeflate: { threshold: 1024 },
    cors: options.corsOrigins?.length ? { origin: options.corsOrigins } : undefined,
  });

  const rooms = new Map<string, Room>();
  const createCounter = new WindowCounter(opts.roomsPerIpPerMinute, 60_000);

  const transport: RoomTransport = {
    emitTo(socketId, event, payload) {
      (io.to(socketId) as unknown as { emit: (e: string, p: unknown) => void }).emit(event, payload);
    },
    evict(socketId, reason: RemovedReason) {
      const s = io.sockets.sockets.get(socketId);
      if (!s) return;
      s.emit('room:removed', { reason });
      s.data.roomCode = null;
      s.data.playerId = null;
    },
  };

  function deleteRoom(room: Room): void {
    if (rooms.get(room.code) !== room) return;
    rooms.delete(room.code);
    room.close();
  }

  function newRoom(): Room {
    if (rooms.size >= opts.maxRooms) throw new RoomError('The server is full right now. Try again later');
    let code = '';
    for (let attempt = 0; attempt < 50; attempt++) {
      code = Array.from({ length: ROOM_CODE_LENGTH }, () => ROOM_CODE_ALPHABET[randomInt(0, ROOM_CODE_ALPHABET.length)]).join('');
      if (!rooms.has(code)) break;
    }
    if (rooms.has(code)) throw new RoomError('Could not create a room. Try again');
    const room = new Room(code, transport, {
      clock,
      botDelay: opts.botDelay,
      botBidDelay: opts.botBidDelay,
      lobbySeatGraceMs: opts.lobbySeatGraceMs,
      onEmpty: (r) => deleteRoom(r),
    });
    rooms.set(code, room);
    return room;
  }

  const sweep = setInterval(() => {
    const now = clock.now();
    for (const room of rooms.values()) {
      if (room.connectedHumans().length === 0 && now - room.lastActivity > opts.idleRoomMs) deleteRoom(room);
    }
    createCounter.prune();
  }, opts.sweepIntervalMs);
  sweep.unref();

  io.on('connection', (rawSocket) => {
    const socket = rawSocket as GameSocket;
    const forwarded = options.trustProxy ? String(socket.handshake.headers['x-forwarded-for'] ?? '').split(',')[0]?.trim() : '';
    socket.data = { roomCode: null, playerId: null, ip: forwarded || socket.handshake.address };
    // Rate limits use real time, independent of the (possibly sped-up) game clock.
    const bucket = new TokenBucket(40, 20);
    const chatBucket = new TokenBucket(5, 0.7);

    const currentRoom = (): { room: Room; playerId: PlayerId } => {
      const code = socket.data.roomCode;
      const playerId = socket.data.playerId;
      const room = code ? rooms.get(code) : undefined;
      if (!room || !playerId || room.seat(playerId)?.socketId !== socket.id) throw new RoomError('You are not in a room');
      return { room, playerId };
    };

    const leaveCurrent = () => {
      const code = socket.data.roomCode;
      if (code) {
        const room = rooms.get(code);
        room?.detach(socket.id);
        void socket.leave(code);
      }
      socket.data.roomCode = null;
      socket.data.playerId = null;
    };

    const enter = (room: Room, seatId: PlayerId): JoinSuccess => {
      if (socket.data.roomCode && (socket.data.roomCode !== room.code || socket.data.playerId !== seatId)) leaveCurrent();
      const seat = room.seat(seatId);
      if (!seat || !seat.token) throw new RoomError('Could not join the room');
      socket.data.roomCode = room.code;
      socket.data.playerId = seat.id;
      void socket.join(room.code);
      room.attach(seat, socket.id);
      return { code: room.code, playerId: seat.id, token: seat.token };
    };

    /** Wrap a handler with rate limiting, validation and error handling. */
    function handle<P, R extends object>(
      event: keyof ClientToServerEvents,
      schema: z.ZodType<P> | null,
      fn: (payload: P) => R | void,
      limiter: TokenBucket = bucket,
    ) {
      return (...args: unknown[]) => {
        const ack = args.find((a): a is (res: Result<R>) => void => typeof a === 'function');
        const reply = (res: Result<R> | Result) => {
          if (ack) ack(res as Result<R>);
        };
        if (!limiter.take()) {
          reply({ ok: false, error: 'Slow down a little' });
          return;
        }
        try {
          const payload = schema ? schema.parse(args[0]) : (undefined as P);
          const out = fn(payload);
          reply({ ok: true, ...(out ?? {}) } as Result<R>);
        } catch (err) {
          if (!(err instanceof RoomError) && !(err instanceof z.ZodError)) console.error(`Error handling ${String(event)}:`, err);
          reply({ ok: false, error: errorMessage(err) });
        }
      };
    }

    socket.on(
      'room:create',
      handle('room:create', schemas.create, ({ name }) => {
        if (!createCounter.hit(socket.data.ip)) throw new RoomError('You are creating rooms too fast. Wait a minute');
        const room = newRoom();
        const seat = room.addHuman(name);
        return enter(room, seat.id);
      }),
    );

    socket.on(
      'room:join',
      handle('room:join', schemas.join, ({ code, name }) => {
        const room = rooms.get(code);
        if (!room) throw new RoomError('No room with that code');
        const seat = room.addHuman(name);
        return enter(room, seat.id);
      }),
    );

    socket.on(
      'room:rejoin',
      handle('room:rejoin', schemas.rejoin, ({ code, token }) => {
        const room = rooms.get(code);
        if (!room) throw new RoomError('That room no longer exists');
        const seat = room.findByToken(token);
        if (!seat) throw new RoomError('Your seat in that room is gone');
        return enter(room, seat.id);
      }),
    );

    socket.on(
      'room:leave',
      handle('room:leave', null, () => {
        const { room, playerId } = currentRoom();
        socket.data.roomCode = null;
        socket.data.playerId = null;
        void socket.leave(room.code);
        room.leave(playerId);
      }),
    );

    socket.on(
      'room:rematch',
      handle('room:rematch', null, () => {
        const { room, playerId } = currentRoom();
        room.rematch(playerId);
      }),
    );

    socket.on(
      'lobby:settings',
      handle('lobby:settings', schemas.settings, (patch) => {
        const { room, playerId } = currentRoom();
        room.updateSettings(playerId, patch);
      }),
    );

    socket.on(
      'lobby:addBot',
      handle('lobby:addBot', schemas.addBot, ({ level }) => {
        const { room, playerId } = currentRoom();
        room.addBot(playerId, level);
      }),
    );

    socket.on(
      'lobby:removeSeat',
      handle('lobby:removeSeat', schemas.removeSeat, ({ playerId: target }) => {
        const { room, playerId } = currentRoom();
        room.removeSeat(playerId, target);
      }),
    );

    socket.on(
      'lobby:profile',
      handle('lobby:profile', schemas.profile, ({ name, color }) => {
        const { room, playerId } = currentRoom();
        room.setProfile(playerId, name, color);
      }),
    );

    socket.on(
      'lobby:start',
      handle('lobby:start', null, () => {
        const { room, playerId } = currentRoom();
        room.start(playerId);
      }),
    );

    socket.on(
      'game:voteKick',
      handle('game:voteKick', schemas.voteKick, ({ playerId: target }) => {
        const { room, playerId } = currentRoom();
        room.voteKick(playerId, target);
      }),
    );

    socket.on(
      'game:action',
      handle('game:action', schemas.action, ({ action }) => {
        const { room, playerId } = currentRoom();
        room.act(playerId, action as unknown as Action);
      }),
    );

    socket.on(
      'chat:send',
      handle(
        'chat:send',
        schemas.chat,
        ({ text }) => {
          const { room, playerId } = currentRoom();
          room.chatFrom(playerId, text);
        },
        chatBucket,
      ),
    );

    socket.on('disconnect', () => {
      leaveCurrent();
    });
  });

  await new Promise<void>((resolve) => http.listen(options.port ?? 0, options.host ?? '0.0.0.0', resolve));
  const address = http.address();
  const port = typeof address === 'object' && address ? address.port : options.port ?? 0;

  return {
    http,
    io,
    rooms,
    url: `http://127.0.0.1:${port}`,
    async close() {
      clearInterval(sweep);
      for (const room of rooms.values()) room.close();
      rooms.clear();
      await new Promise<void>((resolve) => {
        io.close(() => resolve());
      });
    },
  };
}
