import { Dices, DoorOpen, Hourglass, Newspaper, SkipForward, Timer, WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { AFK_EXTENSION_MS, AFK_MAX_EXTENSIONS, CARDS, JAIL_FINE, activeEffects, afkVoters, afkVotesNeeded, availableCash, isFinalRounds, type Action, type GameView } from '@brokedown/shared';
import { api } from '../net/store';
import { money } from '../lib/format';
import { Button } from '../ui/Button';
import { Logo } from '../ui/Logo';
import { secondsLeft, useServerNow } from '../ui/useNow';
import { CARD_STYLE } from './cardStyle';
import { Die } from './Dice';
import { asState, playerById } from './helpers';

function useNewsFlash(view: GameView) {
  const [visibleSerial, setVisibleSerial] = useState<number | null>(null);
  const serial = view.news?.serial ?? null;
  useEffect(() => {
    if (serial === null) return;
    setVisibleSerial(serial);
    const t = window.setTimeout(() => setVisibleSerial((s) => (s === serial ? null : s)), 7000);
    return () => window.clearTimeout(t);
  }, [serial]);
  return visibleSerial !== null && visibleSerial === serial ? view.news : null;
}

/** The card someone just played, shown for a few seconds. */
function useCardFlash(view: GameView) {
  const [visibleSerial, setVisibleSerial] = useState<number | null>(null);
  const serial = view.cardFlash?.serial ?? null;
  const first = useState(serial)[0];
  useEffect(() => {
    // Don't replay an old card when the page first loads.
    if (serial === null || serial === first) return;
    setVisibleSerial(serial);
    const t = window.setTimeout(() => setVisibleSerial((s) => (s === serial ? null : s)), 4500);
    return () => window.clearTimeout(t);
  }, [serial, first]);
  return visibleSerial !== null && visibleSerial === serial ? view.cardFlash : null;
}

function CardFlashView({ view, flash }: { view: GameView; flash: NonNullable<GameView['cardFlash']> }) {
  const { color, icon: Icon } = CARD_STYLE[flash.card];
  const who = playerById(view, flash.playerId);
  return (
    <div key={flash.serial} className="flex w-full max-w-[min(80%,300px)] animate-pop flex-col items-center gap-2 rounded-2xl border-2 bg-black/95 p-[5%] text-center" style={{ borderColor: color, boxShadow: `0 0 40px -6px ${color}` }}>
      <div className="text-[clamp(9px,1.1vw,12px)] font-bold uppercase tracking-wider" style={{ color }}>
        {flash.playerId === view.you ? 'You played' : `${who?.name ?? 'Someone'} played`}
      </div>
      <div className="grid h-[clamp(44px,8cqw,72px)] w-[clamp(44px,8cqw,72px)] place-items-center rounded-xl" style={{ background: `${color}22`, color }}>
        <Icon size={36} strokeWidth={2.2} />
      </div>
      <div className="font-display text-[clamp(16px,2.4vw,26px)] font-bold leading-none" style={{ color }}>{CARDS[flash.card].name}</div>
      <div className="text-[clamp(10px,1.35vw,14px)] leading-snug text-ink/85">{flash.text}</div>
    </div>
  );
}

export function CenterPanel({ view }: { view: GameView }) {
  const now = useServerNow(250, !!view.deadline);
  const me = playerById(view, view.you);
  const current = playerById(view, view.turn.playerId);
  const isMyTurn = view.turn.playerId === view.you && me?.status === 'active';
  const blocked = !!view.pending || !!view.auction || view.debts.length > 0;
  const news = useNewsFlash(view);
  const cardFlash = useCardFlash(view);
  const effects = activeEffects(asState(view)).filter((e) => !e.label.startsWith('Double Rent') && !e.label.startsWith('Haunted'));
  const final = isFinalRounds(asState(view));
  const dl = view.deadline;
  const timeLeft = dl ? secondsLeft(dl.at, now) : null;
  const dice = view.turn.lastDice;
  // Instant feedback: the moment you click, buttons lock and the dice start tumbling.
  // Both clear as soon as the server's next update arrives (or it refuses the action).
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [rollSentAt, setRollSentAt] = useState<number | null>(null);
  const busy = sentAt === view.version;
  const rolling = rollSentAt === view.version;
  const send = (action: Action) => {
    const version = view.version;
    setSentAt(version);
    if (action.type === 'roll') setRollSentAt(version);
    void api.act(action).then((ok) => {
      if (ok) return;
      setSentAt(null);
      setRollSentAt(null);
    });
  };

  let waiting: string | null = null;
  if (view.auction) waiting = 'Auction in progress';
  else if (view.pending && view.pending.playerId !== view.you) waiting = `${playerById(view, view.pending.playerId)?.name ?? 'Someone'} is deciding…`;
  else if (view.debts.length > 0 && !view.debts.some((d) => d.debtorId === view.you)) {
    const debtor = playerById(view, view.debts[0]?.debtorId);
    waiting = `${debtor?.name ?? 'Someone'} is in debt and raising cash…`;
  }

  return (
    <div className="flex h-full flex-col items-center justify-between gap-2 p-[3%] text-center">
      {/* Header */}
      <div className="flex w-full items-center justify-between gap-2 text-[clamp(10px,1.3vw,13px)]">
        <span className="rounded-full border border-line bg-panel/80 px-2.5 py-1 font-semibold text-muted">
          Round <span className="text-ink tabular">{view.round}</span>
          {view.settings.maxRounds > 0 && <span className="tabular"> / {view.settings.maxRounds}</span>}
        </span>
        {final && view.phase === 'playing' && <span className="animate-pulse rounded-full bg-danger/20 px-2.5 py-1 font-bold uppercase tracking-wider text-[#fda4af]">Final rounds</span>}
        <span className="hidden rounded-full border border-line bg-panel/80 px-2.5 py-1 font-semibold text-muted sm:inline">
          Stock <span className="text-ink tabular">{money(view.stock.price)}</span>
        </span>
      </div>

      {/* Middle */}
      <div className="flex min-h-0 w-full flex-1 flex-col items-center justify-center gap-[4%]">
        {news ? (
          <div key={news.serial} className="w-full max-w-[min(92%,420px)] animate-pop rounded-2xl border border-[#60a5fa]/40 bg-[#0b1a33]/95 p-[4%] text-left shadow-xl">
            <div className="mb-1 flex items-center gap-2 text-[clamp(9px,1.1vw,12px)] font-bold uppercase tracking-wider text-[#93c5fd]">
              <Newspaper size={14} /> World News
            </div>
            <div className="font-display text-[clamp(13px,2vw,20px)] font-bold leading-tight">{news.title}</div>
            <div className="mt-1 text-[clamp(10px,1.35vw,14px)] leading-snug text-ink/85">{news.text}</div>
          </div>
        ) : cardFlash ? (
          <CardFlashView view={view} flash={cardFlash} />
        ) : (
          <>
            <RecentLog view={view} />
            {rolling ? (
              <div className="flex items-center gap-[3.5cqw]" aria-label="Rolling the dice">
                <RollingDie size="clamp(40px, 15cqw, 92px)" />
                <RollingDie size="clamp(40px, 15cqw, 92px)" offset={3} />
              </div>
            ) : dice ? (
              // Keyed by the roll itself (not every state update), so the dice only tumble when someone rolls.
              <div className="flex items-center gap-[3.5cqw]">
                <Die value={dice[0]} rollKey={`${view.turnNumber}-${view.turn.doublesCount}-a-${dice.join('')}`} size="clamp(40px, 15cqw, 92px)" />
                <Die value={dice[1]} rollKey={`${view.turnNumber}-${view.turn.doublesCount}-b-${dice.join('')}`} size="clamp(40px, 15cqw, 92px)" />
              </div>
            ) : (
              <div className="hidden opacity-90 sm:block">
                <Logo size="md" />
              </div>
            )}
          </>
        )}

        {/* Turn line */}
        {current && view.phase === 'playing' && (
          <div className="flex items-center gap-2 text-[clamp(11px,1.5vw,15px)]">
            <span className="h-3 w-3 rounded-full ring-2 ring-white/40" style={{ background: current.color }} />
            <span className="font-semibold">{isMyTurn ? 'Your turn' : `${current.name}'s turn`}</span>
            {timeLeft !== null && (
              <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold tabular ${timeLeft <= 5 ? 'bg-danger/20 text-[#fda4af]' : 'bg-white/5 text-muted'}`}>
                <Timer size={12} /> {timeLeft}s
              </span>
            )}
          </div>
        )}

        {/* Actions */}
        {isMyTurn && !blocked && me && (
          <div className="flex flex-wrap items-center justify-center gap-2">
            {view.turn.stage === 'preRoll' && me.jailed && (
              <Button variant="gold" icon={<DoorOpen size={16} />} disabled={busy || availableCash(asState(view), me.id) < JAIL_FINE} onClick={() => send({ type: 'payJailFine' })}>
                Pay {money(JAIL_FINE)}
              </Button>
            )}
            {view.turn.stage === 'preRoll' && (
              <Button variant="primary" size="lg" icon={<Dices size={18} />} disabled={busy} onClick={() => send({ type: 'roll' })}>
                {me.jailed ? 'Roll for doubles' : view.turn.doublesCount > 0 ? 'Roll again' : view.turn.luckyDice ? 'Roll (Lucky Dice)' : 'Roll dice'}
              </Button>
            )}
            {view.turn.stage === 'postRoll' && (
              <Button variant="secondary" size="lg" icon={<SkipForward size={18} />} disabled={busy} onClick={() => send({ type: 'endTurn' })}>
                End turn
              </Button>
            )}
          </div>
        )}
        {isMyTurn && view.debts.length > 0 && !view.debts.some((d) => d.debtorId === view.you) && <div className="text-xs text-muted">Waiting for debts to be settled before you continue.</div>}
        <AfkNotice view={view} timeLeft={timeLeft} />
        {waiting && (
          <div className="inline-flex items-center gap-2 rounded-full bg-white/5 px-3 py-1.5 text-[clamp(10px,1.3vw,13px)] text-muted">
            <Hourglass size={13} className="animate-pulse" /> {waiting}
          </div>
        )}
      </div>

      {/* Effects */}
      <div className="flex max-h-[22%] w-full flex-wrap justify-center gap-1 overflow-hidden">
        {effects.map((e) => (
          <span key={e.id} className={`rounded-full border px-2 py-0.5 text-[clamp(9px,1.05vw,11px)] font-semibold ${(e.mult ?? 1) >= 1 && e.kind !== 'buildCostMult' ? 'border-gold/30 bg-gold/10 text-gold' : 'border-[#60a5fa]/30 bg-[#60a5fa]/10 text-[#93c5fd]'}`}>
            {e.label}
            {e.expiresRound !== undefined && <span className="ml-1 opacity-70">· {Math.max(1, e.expiresRound - view.round)}r</span>}
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * Shown while the game waits for a player who dropped out: how long until auto-play
 * takes over, and a vote for the others to give them more time.
 */
function AfkNotice({ view, timeLeft }: { view: GameView; timeLeft: number | null }) {
  const afkPlayer = playerById(view, view.deadline?.playerId);
  if (!afkPlayer || afkPlayer.connected || afkPlayer.isBot || !afkPlayer.afk) return null;
  const state = asState(view);
  const me = playerById(view, view.you);
  const canVote = !!me && afkVoters(state, afkPlayer.id).some((p) => p.id === me.id);
  const needed = afkVotesNeeded(state, afkPlayer.id);
  const { votes, extensions } = afkPlayer.afk;
  const voted = !!me && votes.includes(me.id);
  const maxed = extensions >= AFK_MAX_EXTENSIONS;
  return (
    <div className="flex max-w-[92%] flex-wrap items-center justify-center gap-2 rounded-xl border border-[#fb923c]/30 bg-[#fb923c]/10 px-3 py-2 text-[clamp(10px,1.3vw,13px)]" role="status">
      <WifiOff size={14} className="shrink-0 text-[#fdba74]" />
      <span>
        <span className="font-semibold">{afkPlayer.name}</span> dropped out.{' '}
        {timeLeft !== null && <span className="tabular text-muted">Auto-play in {timeLeft}s.</span>}
      </span>
      {canVote && !maxed && (
        <Button size="sm" variant="secondary" disabled={voted} onClick={() => void api.act({ type: 'voteAfkTime' })}>
          {voted ? `Voted (${votes.length}/${needed})` : `Wait ${AFK_EXTENSION_MS / 1000}s more${needed > 1 ? ` (${votes.length}/${needed})` : ''}`}
        </Button>
      )}
    </div>
  );
}

/** The last few things that happened, just above the dice. Newest at the bottom. */
function RecentLog({ view }: { view: GameView }) {
  const entries = view.log.filter((e) => e.kind !== 'system').slice(-3);
  if (entries.length === 0) return null;
  return (
    <ol className="flex w-full max-w-[min(92%,460px)] flex-col items-center gap-0.5 text-[clamp(10px,1.25vw,13px)] leading-snug" aria-label="Latest moves">
      {entries.map((e, i) => (
        <li key={e.id} className={`animate-pop ${i === entries.length - 1 ? 'text-ink' : i === entries.length - 2 ? 'text-ink/60' : 'text-ink/35'}`}>
          {e.text}
        </li>
      ))}
    </ol>
  );
}

/** A die that keeps tumbling with changing faces while we wait for the server's roll. */
function RollingDie({ size, offset = 0 }: { size: string; offset?: number }) {
  const [face, setFace] = useState(1 + offset);
  useEffect(() => {
    const timer = window.setInterval(() => setFace((f) => (f % 6) + 1), 90);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <span className="motion-move inline-block animate-[dice-spin_0.45s_linear_infinite]">
      <Die value={face} rollKey="rolling" size={size} />
    </span>
  );
}
