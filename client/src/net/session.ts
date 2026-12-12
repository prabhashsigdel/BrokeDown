// The rejoin token for each room lives in this browser only (localStorage).
// It is never shown in the UI or put in URLs.

export interface Session {
  code: string;
  token: string;
  playerId: string;
}

const KEY = 'brokedown.session.v1';
const NAME_KEY = 'brokedown.name.v1';

export function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<Session>;
    if (typeof s.code === 'string' && typeof s.token === 'string' && typeof s.playerId === 'string') return s as Session;
  } catch {
    /* ignore corrupt storage */
  }
  return null;
}

export function saveSession(s: Session): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage may be unavailable (private mode) */
  }
}

export function clearSession(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

export function loadName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    /* ignore */
  }
}
