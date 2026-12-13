import { Bot, Ghost, Handshake, Newspaper, Play, Users } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { NAME_MAX_LENGTH, ROOM_CODE_LENGTH, cleanName, normalizeRoomCode } from '@brokedown/shared';
import { api, useStore } from '../net/store';
import { loadName, saveName } from '../net/session';
import { Button } from '../ui/Button';
import { Logo } from '../ui/Logo';
import { HowToPlayButton } from '../ui/HowToPlay';

const FEATURES = [
  { icon: Handshake, title: 'Lease & auction', text: 'Rent out your countries for steady cash, add a buy option, or auction land to the highest bidder.' },
  { icon: Ghost, title: 'Ghosts', text: "Going broke doesn't end your game. Come back as a ghost and haunt the leaders." },
  { icon: Newspaper, title: '45 world events', text: 'Market crashes, tourism booms, Olympics, trade wars, and choices that can make or break you.' },
  { icon: Bot, title: 'Bots optional', text: 'Play with friends, fill empty seats with bots, or both.' },
];

export function Home() {
  const inviteCode = useStore((s) => s.inviteCode);
  const status = useStore((s) => s.status);
  const rejoining = useStore((s) => s.rejoining);
  const [name, setName] = useState(loadName);
  const [code, setCode] = useState(inviteCode ?? '');
  const [busy, setBusy] = useState(false);
  const cleaned = cleanName(name);
  const ready = status === 'connected' && !rejoining && !busy;

  const run = async (fn: () => Promise<boolean>) => {
    if (!cleaned) return;
    saveName(cleaned);
    setBusy(true);
    await fn();
    setBusy(false);
  };

  const onCreate = (e: FormEvent) => {
    e.preventDefault();
    void run(() => api.createRoom(cleaned));
  };
  const onJoin = (e: FormEvent) => {
    e.preventDefault();
    const c = normalizeRoomCode(inviteCode ?? code);
    if (c.length !== ROOM_CODE_LENGTH) return;
    void run(() => api.joinRoom(c, cleaned));
  };

  const nameInput = (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">Your name</span>
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={NAME_MAX_LENGTH}
        autoComplete="nickname"
        className="h-12 w-full rounded-xl border border-line-strong bg-bg/60 px-4 text-base outline-none transition placeholder:text-faint focus:border-money/70 focus:ring-2 focus:ring-money/20"
      />
    </label>
  );

  return (
    // Full-width layout: hero and form share the first screen, features run across the bottom.
    <div className="flex min-h-full flex-col px-5 py-8 sm:px-10 sm:py-10 xl:px-20">
      <header className="flex items-center justify-between">
        <Logo size="md" />
        <HowToPlayButton size="md" />
      </header>

      <div className="grid flex-1 items-center gap-12 py-10 lg:grid-cols-[minmax(0,1.25fr)_minmax(360px,520px)] lg:gap-16 xl:gap-24">
        <section>
          <h1 className="font-display text-5xl font-bold leading-[1.02] tracking-[-0.03em] sm:text-7xl xl:text-[5.75rem]">
            Buy the world.
            <br />
            Bankrupt your friends.
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-muted xl:text-xl">
            An online board game about countries, cash and bad decisions. Trade, lease, auction and sabotage your way to the top before the clock runs out.
          </p>
        </section>

        <section className="rounded-3xl border border-line-strong bg-panel p-6 sm:p-8 xl:p-10">
          {inviteCode ? (
            <form onSubmit={onJoin} className="space-y-5">
              <div>
                <div className="text-sm text-muted">You've been invited to room</div>
                <div className="mt-1 font-display text-3xl font-bold tracking-[0.2em] text-ink">{inviteCode}</div>
              </div>
              {nameInput}
              <Button type="submit" variant="primary" size="lg" block disabled={!ready || !cleaned} icon={<Users size={18} />}>
                {rejoining ? 'Reconnecting…' : 'Join game'}
              </Button>
              <button type="button" onClick={() => api.cancelInvite()} className="w-full text-center text-sm text-muted hover:text-ink">
                Create my own room instead
              </button>
            </form>
          ) : (
            <div className="space-y-6">
              <form onSubmit={onCreate} className="space-y-4">
                <h2 className="font-display text-xl font-semibold">Start a game</h2>
                {nameInput}
                <Button type="submit" variant="primary" size="lg" block disabled={!ready || !cleaned} icon={<Play size={18} />}>
                  {rejoining ? 'Reconnecting…' : 'Create room'}
                </Button>
              </form>
              <div className="flex items-center gap-3 text-xs font-semibold uppercase tracking-wider text-faint">
                <div className="h-px flex-1 bg-line" /> or join a friend <div className="h-px flex-1 bg-line" />
              </div>
              <form onSubmit={onJoin} className="flex gap-2">
                <input
                  value={code}
                  onChange={(e) => setCode(normalizeRoomCode(e.target.value))}
                  placeholder="ROOM CODE"
                  aria-label="Room code"
                  className="h-12 min-w-0 flex-1 rounded-xl border border-line-strong bg-bg/60 px-4 font-display text-lg font-semibold uppercase tracking-[0.2em] outline-none transition placeholder:tracking-[0.15em] placeholder:text-faint focus:border-gold/70 focus:ring-2 focus:ring-gold/20"
                />
                <Button type="submit" variant="gold" size="lg" disabled={!ready || !cleaned || normalizeRoomCode(code).length !== ROOM_CODE_LENGTH}>
                  Join
                </Button>
              </form>
              {!cleaned && <p className="text-center text-xs text-faint">Enter your name to create or join a room.</p>}
            </div>
          )}
        </section>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {FEATURES.map((f) => (
          <div key={f.title} className="rounded-2xl border border-line bg-panel p-5">
            <f.icon size={22} className="mb-3 text-money" />
            <div className="font-semibold">{f.title}</div>
            <div className="mt-1 text-sm leading-relaxed text-muted">{f.text}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
