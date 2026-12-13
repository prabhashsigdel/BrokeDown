import { io, type Socket } from 'socket.io-client';
import { create } from 'zustand';
import {
  normalizeRoomCode,
  type Action,
  type ChatMessage,
  type ClientToServerEvents,
  type GameView,
  type JoinSuccess,
  type RemovedReason,
  type Result,
  type RoomInfo,
  type ServerToClientEvents,
} from '@brokedown/shared';
import { clearSession, loadSession, saveSession } from './session';

export type ConnectionStatus = 'connecting' | 'connected' | 'offline';

export interface Toast {
  id: number;
  text: string;
  tone: 'error' | 'info' | 'success';
}

interface StoreState {
  status: ConnectionStatus;
  room: RoomInfo | null;
  game: GameView | null;
  /** serverNow - Date.now() at the time of the last update. */
  clockOffset: number;
  chat: ChatMessage[];
  unreadChat: number;
  chatOpen: boolean;
  toasts: Toast[];
  /** Why we were removed from the last room, shown on the home screen. */
  removed: RemovedReason | null;
  /** True while trying to rejoin a saved session. */
  rejoining: boolean;
  /** Room code from the URL when the user has no seat in it (shows the join form). */
  inviteCode: string | null;
}

export const useStore = create<StoreState>(() => ({
  status: 'connecting',
  room: null,
  game: null,
  clockOffset: 0,
  chat: [],
  unreadChat: 0,
  chatOpen: false,
  toasts: [],
  removed: null,
  rejoining: false,
  inviteCode: null,
}));

const set = useStore.setState;
const get = useStore.getState;

let toastSerial = 0;
export function toast(text: string, tone: Toast['tone'] = 'info'): void {
  toastSerial += 1;
  const id = toastSerial;
  set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, tone }] }));
  window.setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), tone === 'error' ? 4500 : 3000);
}

/** Server time right now, corrected for clock differences. */
export function serverNow(): number {
  return Date.now() + get().clockOffset;
}

// ---------------------------------------------------------------------------
// Connection
// ---------------------------------------------------------------------------

const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io({
  autoConnect: false,
  transports: ['websocket', 'polling'],
  reconnectionDelay: 500,
  reconnectionDelayMax: 4000,
});

function urlRoomCode(): string | null {
  const m = window.location.pathname.match(/^\/room\/([A-Za-z0-9]{4,10})\/?$/);
  return m?.[1] ? normalizeRoomCode(m[1]) : null;
}

function setUrl(code: string | null): void {
  const target = code ? `/room/${code}` : '/';
  if (window.location.pathname !== target) window.history.pushState(null, '', target);
}

function call<R = object>(event: string, payload?: unknown): Promise<Result<R>> {
  return new Promise((resolve) => {
    if (!socket.connected) {
      resolve({ ok: false, error: 'Not connected. Reconnecting…' });
      return;
    }
    const timer = window.setTimeout(() => resolve({ ok: false, error: 'The server did not respond. Try again.' }), 8000);
    const done = (res: Result<R>) => {
      window.clearTimeout(timer);
      resolve(res);
    };
    const emit = socket.emit.bind(socket) as unknown as (...args: unknown[]) => void;
    if (payload === undefined) emit(event, done);
    else emit(event, payload, done);
  });
}

/** Send a request; failures show an error toast. Resolves true on success. */
async function request(event: string, payload?: unknown): Promise<boolean> {
  const res = await call(event, payload);
  if (!res.ok) toast(res.error, 'error');
  return res.ok;
}

function enteredRoom(res: JoinSuccess): void {
  saveSession({ code: res.code, token: res.token, playerId: res.playerId });
  set({ removed: null, inviteCode: null });
  setUrl(res.code);
}

async function tryRejoin(): Promise<void> {
  const session = loadSession();
  const fromUrl = urlRoomCode();
  if (!session || (fromUrl && fromUrl !== session.code)) {
    set({ inviteCode: fromUrl, rejoining: false });
    return;
  }
  set({ rejoining: true });
  const res = await call<JoinSuccess>('room:rejoin', { code: session.code, token: session.token });
  if (res.ok) {
    enteredRoom(res);
  } else {
    clearSession();
    set({ room: null, game: null, chat: [], inviteCode: fromUrl });
    if (fromUrl) toast(res.error, 'error');
    else setUrl(null);
  }
  set({ rejoining: false });
}

socket.on('connect', () => {
  set({ status: 'connected' });
  void tryRejoin();
});
socket.on('disconnect', () => set({ status: 'offline' }));
socket.io.on('reconnect_attempt', () => set({ status: 'connecting' }));

socket.on('room:update', (room) => {
  const prev = get().room;
  set({ room });
  if (room.phase === 'lobby' && prev?.phase === 'ended') set({ game: null });
});

socket.on('game:update', ({ view, serverNow: now }) => {
  set({ game: view, clockOffset: now - Date.now() });
});

socket.on('chat:history', (chat) => set({ chat, unreadChat: 0 }));
socket.on('chat:message', (msg) => {
  set((s) => ({
    chat: [...s.chat.slice(-149), msg],
    unreadChat: s.chatOpen || msg.playerId === s.room?.you ? s.unreadChat : s.unreadChat + 1,
  }));
});

socket.on('room:removed', ({ reason }) => {
  clearSession();
  set({ room: null, game: null, chat: [], removed: reason, inviteCode: null });
  setUrl(null);
  if (reason === 'kicked') toast('The host removed you from the room.', 'error');
  if (reason === 'votedOut') toast('The other players voted to remove you from the game.', 'error');
  if (reason === 'replaced') toast('You opened this game in another tab.', 'info');
});

window.addEventListener('popstate', () => {
  // Navigating back to "/" while in a room keeps the seat; just restore the URL.
  const room = get().room;
  if (room) setUrl(room.code);
  else set({ inviteCode: urlRoomCode() });
});

export function connect(): void {
  set({ inviteCode: urlRoomCode() });
  socket.connect();
}

// ---------------------------------------------------------------------------
// Commands used by the UI
// ---------------------------------------------------------------------------

export const api = {
  async createRoom(name: string): Promise<boolean> {
    const res = await call<JoinSuccess>('room:create', { name });
    if (!res.ok) {
      toast(res.error, 'error');
      return false;
    }
    enteredRoom(res);
    return true;
  },
  async joinRoom(code: string, name: string): Promise<boolean> {
    const res = await call<JoinSuccess>('room:join', { code, name });
    if (!res.ok) {
      toast(res.error, 'error');
      return false;
    }
    enteredRoom(res);
    return true;
  },
  async leaveRoom(): Promise<void> {
    await call('room:leave');
    clearSession();
    set({ room: null, game: null, chat: [], inviteCode: null });
    setUrl(null);
  },
  cancelInvite(): void {
    set({ inviteCode: null });
    setUrl(null);
  },
  rematch: () => request('room:rematch'),
  updateSettings: (patch: object) => request('lobby:settings', patch),
  addBot: (level: 'easy' | 'normal') => request('lobby:addBot', { level }),
  removeSeat: (playerId: string) => request('lobby:removeSeat', { playerId }),
  voteKick: (playerId: string) => request('game:voteKick', { playerId }),
  setProfile: (patch: { name?: string; color?: string }) => request('lobby:profile', patch),
  start: () => request('lobby:start'),
  act: (action: Action) => request('game:action', { action }),
  async chat(text: string): Promise<boolean> {
    return request('chat:send', { text });
  },
  setChatOpen(open: boolean): void {
    set({ chatOpen: open, unreadChat: open ? 0 : get().unreadChat });
  },
};
