import { Bot, Check, Copy, Crown, LogOut, Play, UserMinus, Wifi, WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { MAX_PLAYERS, MIN_PLAYERS, PLAYER_COLORS, SETTING_OPTIONS, cleanName, type RoomInfo } from '@brokedown/shared';
import { api, toast } from '../net/store';
import { money } from '../lib/format';
import { Button } from '../ui/Button';
import { Chat } from '../ui/Chat';
import { Logo } from '../ui/Logo';
import { HowToPlayButton } from '../ui/HowToPlay';

function Segmented<T extends number | boolean>({ value, options, onChange, label, format, disabled }: { value: T; options: readonly T[]; onChange: (v: T) => Promise<boolean>; label: string; format: (v: T) => string; disabled: boolean }) {
  // Show the new choice straight away; the server's answer confirms it (or puts it back).
  const [pending, setPending] = useState<T | null>(null);
  useEffect(() => setPending(null), [value]);
  const shown = pending ?? value;
  return (
    <div>
      <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted">{label}</div>
      <div className="grid gap-1 rounded-xl border border-line bg-bg/50 p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map((o) => (
          <button
            key={String(o)}
            disabled={disabled}
            onClick={() => {
              if (o === shown) return;
              setPending(o);
              void onChange(o).then((ok) => !ok && setPending(null));
            }}
            className={`h-9 rounded-lg text-sm font-semibold transition-colors duration-100 ${o === shown ? 'bg-panel-3 text-ink shadow' : 'text-muted hover:text-ink disabled:hover:text-muted'}`}
          >
            {format(o)}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Lobby({ room }: { room: RoomInfo }) {
  const isHost = room.hostId === room.you;
  const me = room.seats.find((s) => s.id === room.you);
  const [copied, setCopied] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(me?.name ?? '');
  const link = `${window.location.origin}/room/${room.code}`;
  const offline = room.seats.filter((s) => !s.connected);
  const canStart = room.seats.length >= MIN_PLAYERS && offline.length === 0;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast('Could not copy. Share the room code instead.', 'error');
    }
  };

  const saveName = async () => {
    const n = cleanName(nameDraft);
    setEditingName(false);
    if (n && n !== me?.name) await api.setProfile({ name: n });
  };

  return (
    <div className="flex min-h-full flex-col px-4 py-6 sm:px-8 xl:px-14">
      <header className="mb-6 flex items-center justify-between gap-3">
        <Logo />
        <div className="flex items-center gap-1">
          <HowToPlayButton />
          <Button variant="ghost" size="sm" icon={<LogOut size={15} />} onClick={() => void api.leaveRoom()}>
            Leave
          </Button>
        </div>
      </header>

      <div className="grid flex-1 gap-5 lg:grid-cols-[minmax(0,1fr)_380px] 2xl:grid-cols-[minmax(0,1fr)_460px]">
        <div className="space-y-5">
          <section className="flex flex-col gap-4 rounded-3xl border border-line-strong bg-panel/80 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-muted">Room code</div>
              <div className="font-display text-4xl font-bold tracking-[0.25em] text-ink">{room.code}</div>
            </div>
            <div className="flex flex-col gap-2 sm:items-end">
              <Button variant={copied ? 'primary' : 'secondary'} icon={copied ? <Check size={16} /> : <Copy size={16} />} onClick={() => void copy()}>
                {copied ? 'Link copied' : 'Copy invite link'}
              </Button>
              <span className="text-xs text-faint">Friends can also join with the code.</span>
            </div>
          </section>

          <section className="rounded-3xl border border-line bg-panel/70 p-5 sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold">
                Players <span className="text-muted">{room.seats.length}/{MAX_PLAYERS}</span>
              </h2>
              {isHost && room.seats.length < MAX_PLAYERS && (
                <div className="flex gap-2">
                  <Button size="sm" icon={<Bot size={14} />} onClick={() => void api.addBot('easy')}>
                    Easy bot
                  </Button>
                  <Button size="sm" icon={<Bot size={14} />} onClick={() => void api.addBot('normal')}>
                    Normal bot
                  </Button>
                </div>
              )}
            </div>
            <ul className="space-y-2">
              {room.seats.map((s) => (
                <li key={s.id} className={`flex items-center gap-3 rounded-2xl border px-3 py-2.5 ${s.id === room.you ? 'border-line-strong bg-panel-2' : 'border-line bg-panel-2/40'}`}>
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full font-display text-sm font-bold text-white shadow-inner" style={{ background: s.color }}>
                    {s.isBot ? <Bot size={16} /> : s.name.slice(0, 1).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    {s.id === room.you && editingName ? (
                      <input
                        autoFocus
                        value={nameDraft}
                        onChange={(e) => setNameDraft(e.target.value)}
                        onBlur={() => void saveName()}
                        onKeyDown={(e) => e.key === 'Enter' && void saveName()}
                        maxLength={20}
                        className="h-8 w-full max-w-[220px] rounded-lg border border-line-strong bg-bg px-2 text-sm outline-none focus:border-money/70"
                      />
                    ) : (
                      <div className="flex items-center gap-1.5 truncate font-semibold">
                        {s.name}
                        {s.id === room.you && (
                          <button className="text-xs font-normal text-muted underline-offset-2 hover:text-ink hover:underline" onClick={() => { setNameDraft(s.name); setEditingName(true); }}>
                            (you · rename)
                          </button>
                        )}
                      </div>
                    )}
                    <div className="flex items-center gap-2 text-xs text-muted">
                      {s.isHost && (
                        <span className="inline-flex items-center gap-1 text-gold">
                          <Crown size={12} /> Host
                        </span>
                      )}
                      {s.isBot ? <span>{s.botLevel === 'easy' ? 'Easy' : 'Normal'} bot</span> : s.connected ? <span className="inline-flex items-center gap-1"><Wifi size={12} /> Online</span> : <span className="inline-flex items-center gap-1 text-danger"><WifiOff size={12} /> Reconnecting…</span>}
                    </div>
                  </div>
                  {isHost && s.id !== room.you && (
                    <button onClick={() => void api.removeSeat(s.id)} className="rounded-lg p-2 text-faint transition hover:bg-danger/10 hover:text-danger" aria-label={`Remove ${s.name}`}>
                      <UserMinus size={16} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {me && (
              <div className="mt-5">
                <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Your color</div>
                <div className="flex flex-wrap gap-2">
                  {PLAYER_COLORS.map((c) => {
                    const taken = room.seats.some((s) => s.color === c && s.id !== me.id);
                    return (
                      <button
                        key={c}
                        disabled={taken}
                        onClick={() => c !== me.color && void api.setProfile({ color: c })}
                        className={`h-8 w-8 rounded-full border-2 transition ${me.color === c ? 'scale-110 border-white' : 'border-transparent hover:scale-105'} disabled:opacity-20`}
                        style={{ background: c }}
                        aria-label={taken ? 'Color taken' : 'Pick color'}
                      />
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          <section className="rounded-3xl border border-line bg-panel/70 p-5 sm:p-6">
            <h2 className="mb-4 font-display text-lg font-semibold">
              Game settings {!isHost && <span className="text-sm font-normal text-muted">(set by the host)</span>}
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Segmented label="Round limit" value={room.settings.maxRounds} options={SETTING_OPTIONS.maxRounds} format={(v) => (v === 0 ? 'Unlimited' : `${v}`)} onChange={(v) => api.updateSettings({ maxRounds: v })} disabled={!isHost} />
              <Segmented label="Starting cash" value={room.settings.startingCash} options={SETTING_OPTIONS.startingCash} format={(v) => money(v)} onChange={(v) => api.updateSettings({ startingCash: v })} disabled={!isHost} />
              <Segmented label="Turn timer" value={room.settings.turnTimer} options={SETTING_OPTIONS.turnTimer} format={(v) => (v === 0 ? 'Off' : `${v}s`)} onChange={(v) => api.updateSettings({ turnTimer: v })} disabled={!isHost} />
              <Segmented label="Auctions" value={room.settings.auctions} options={[true, false] as const} format={(v) => (v ? 'On' : 'Off')} onChange={(v) => api.updateSettings({ auctions: v })} disabled={!isHost} />
            </div>
          </section>

          <div className="flex flex-col items-center gap-2">
            {isHost ? (
              <>
                <Button variant="primary" size="lg" className="w-full sm:w-72" disabled={!canStart} icon={<Play size={18} />} onClick={() => void api.start()}>
                  Start game
                </Button>
                <span className="text-xs text-faint">
                  {room.seats.length < MIN_PLAYERS ? 'Invite a friend or add a bot to start.' : offline.length > 0 ? `Waiting for ${offline.map((s) => s.name).join(', ')}…` : 'Everyone is ready.'}
                </span>
              </>
            ) : (
              <div className="rounded-full border border-line bg-panel-2 px-5 py-2.5 text-sm text-muted">Waiting for the host to start the game…</div>
            )}
          </div>
        </div>

        <aside className="flex h-[420px] flex-col overflow-hidden rounded-3xl border border-line bg-panel/70 lg:h-auto lg:max-h-[calc(100dvh-7rem)]">
          <div className="border-b border-line px-4 py-3 font-display font-semibold">Chat</div>
          <Chat className="flex-1" />
        </aside>
      </div>
    </div>
  );
}
