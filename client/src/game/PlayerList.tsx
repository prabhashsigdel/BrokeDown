import { ArrowLeftRight, Bot, Crown, Ghost, Layers, Lock, UserX, WifiOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { netWorth, propertiesOf, type GameView, type KickVoteInfo, type ViewPlayer } from '@brokedown/shared';
import { money, signedMoney } from '../lib/format';
import { api } from '../net/store';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { secondsLeft, useServerNow } from '../ui/useNow';
import { asState, playerById } from './helpers';
import { ui } from './uiStore';

export function PlayerList({ view, hostId, kickVote }: { view: GameView; hostId: string; kickVote: KickVoteInfo | null }) {
  const state = asState(view);
  const order = view.order.map((id) => view.players.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p);
  const me = view.players.find((p) => p.id === view.you);
  const [confirmKick, setConfirmKick] = useState<ViewPlayer | null>(null);
  const playing = view.phase === 'playing';
  const iCanVote = !!me && me.status !== 'left' && playing;
  const floaters = useCashFloaters(view);

  return (
    <div className="space-y-1.5">
      {kickVote && <KickVoteBanner view={view} vote={kickVote} />}
      {order.map((p) => {
        const current = view.turn.playerId === p.id && playing;
        const out = p.status !== 'active';
        const debt = view.debts.filter((d) => d.debtorId === p.id).reduce((s, d) => s + d.amount, 0);
        const props = propertiesOf(state, p.id).length;
        const canTrade = me?.status === 'active' && !out && p.id !== view.you && playing;
        const canKick = iCanVote && !p.isBot && p.id !== view.you && p.status !== 'left' && !kickVote;
        return (
          <div
            key={p.id}
            className={`group relative overflow-hidden rounded-xl border px-3 py-2 transition-colors duration-150 ${current ? 'border-gold/60 bg-panel-2 shadow-[0_0_0_1px_rgba(251,191,36,0.25)]' : 'border-line bg-panel/60'} ${out ? 'opacity-55' : ''}`}
          >
            <span className="absolute inset-y-0 left-0 w-1" style={{ background: p.color }} />
            <div className="flex items-center gap-2">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold text-white" style={{ background: p.color }}>
                {p.status === 'ghost' ? <Ghost size={14} /> : p.isBot ? <Bot size={14} /> : p.name.slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1 truncate text-sm font-semibold">
                  <span className="truncate">{p.id === view.you ? `${p.name} (you)` : p.name}</span>
                  {p.id === hostId && <Crown size={12} className="shrink-0 text-gold" />}
                  {!p.connected && !p.isBot && p.status === 'active' && <WifiOff size={12} className="shrink-0 text-danger" aria-label="Disconnected" />}
                </div>
                <div className="flex items-center gap-2 text-[11px] text-muted">
                  {p.status === 'ghost' ? (
                    <span className="text-ghost">Ghost</span>
                  ) : p.status === 'left' ? (
                    <span>Left the game</span>
                  ) : (
                    <>
                      <span title="Properties">{props} props</span>
                      <span className="inline-flex items-center gap-0.5" title="Ability cards">
                        <Layers size={11} /> {p.cardCount}
                      </span>
                      {p.jailed && (
                        <span className="inline-flex items-center gap-0.5 text-[#fdba74]">
                          <Lock size={11} /> Detained
                        </span>
                      )}
                    </>
                  )}
                </div>
              </div>
              <div className="relative text-right">
                {(floaters[p.id] ?? []).map((f) => (
                  <span
                    key={f.id}
                    aria-hidden
                    className={`pointer-events-none absolute right-full top-0 mr-2 whitespace-nowrap animate-[cash-float_1.6s_var(--ease-out-strong)_forwards] font-display text-sm font-bold tabular ${f.delta > 0 ? 'text-lime' : 'text-[#fda4af]'}`}
                  >
                    {signedMoney(f.delta)}
                  </span>
                ))}
                {p.status === 'active' ? (
                  <>
                    <div className="font-display text-sm font-bold tabular text-money">{money(p.cash)}</div>
                    <div className="text-[10px] tabular text-faint" title="Net worth">
                      worth {money(netWorth(state, p.id))}
                    </div>
                  </>
                ) : (
                  <span className="text-xs text-faint">{p.bankruptOrder ? `#${p.bankruptOrder} out` : ''}</span>
                )}
              </div>
            </div>
            {debt > 0 && <div className="mt-1.5 rounded-md bg-danger/15 px-2 py-0.5 text-[11px] font-semibold text-[#fda4af]">In debt: owes {money(debt)}</div>}

            {/* Row actions: always shown on touch screens; with a mouse, on hover or keyboard focus. */}
            {(canTrade || canKick) && (
              <div className="mt-2 flex justify-end gap-1.5 [@media(hover:hover)]:hidden [@media(hover:hover)]:group-focus-within:flex [@media(hover:hover)]:group-hover:flex">
                {canTrade && (
                  <Button size="sm" className="!h-7" icon={<ArrowLeftRight size={13} />} onClick={() => ui.openTrade(p.id)} aria-label={`Trade with ${p.name}`}>
                    Trade
                  </Button>
                )}
                {canKick && (
                  <Button size="sm" variant="ghost" className="!h-7" icon={<UserX size={13} />} onClick={() => setConfirmKick(p)} aria-label={`Vote to kick ${p.name}`}>
                    Kick
                  </Button>
                )}
              </div>
            )}
          </div>
        );
      })}

      {confirmKick && (
        <Modal
          title={
            <span className="flex items-center gap-2">
              <UserX size={18} /> Vote to kick {confirmKick.name}?
            </span>
          }
          onClose={() => setConfirmKick(null)}
          width="sm"
          footer={
            <>
              <Button variant="ghost" onClick={() => setConfirmKick(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  const target = confirmKick;
                  setConfirmKick(null);
                  void api.voteKick(target.id);
                }}
              >
                Start the vote
              </Button>
            </>
          }
        >
          <p className="text-sm leading-relaxed text-muted">
            The other players have 60 seconds to agree. If the vote passes, {confirmKick.name} leaves the game: their properties go back to the bank and they can't rejoin.
            {!confirmKick.connected && ' They are disconnected, so your vote may be enough on its own.'}
          </p>
        </Modal>
      )}
    </div>
  );
}

/** The open kick vote: who it's about, the count, time left, and a button for everyone who can still vote. */
function KickVoteBanner({ view, vote }: { view: GameView; vote: KickVoteInfo }) {
  const now = useServerNow(500);
  const target = playerById(view, vote.targetId);
  const starter = playerById(view, vote.startedBy);
  const me = playerById(view, view.you);
  if (!target) return null;
  const voted = !!view.you && vote.votes.includes(view.you);
  const isTarget = me?.id === target.id;
  const canVote = !!me && !isTarget && me.status !== 'left' && !voted;
  return (
    <div className="rounded-xl border border-danger/40 bg-danger/10 p-3 text-sm" role="status">
      <div className="flex items-center gap-2 font-semibold">
        <UserX size={15} className="shrink-0 text-[#fda4af]" />
        <span className="min-w-0 flex-1">{isTarget ? 'The others are voting to kick you' : `Vote to kick ${target.name}`}</span>
        <span className="text-xs tabular text-muted">{secondsLeft(vote.endsAt, now)}s</span>
      </div>
      <div className="mt-1 text-xs text-muted">
        Started by {starter?.name ?? 'someone'} · {vote.votes.length}/{vote.needed} votes
      </div>
      {canVote && (
        <Button size="sm" variant="danger" className="mt-2" block onClick={() => void api.voteKick(target.id)}>
          Vote yes
        </Button>
      )}
      {voted && !isTarget && <div className="mt-2 text-xs font-semibold text-[#fda4af]">You voted yes.</div>}
    </div>
  );
}

interface Floater {
  id: number;
  delta: number;
}
const FLOAT_MS = 1600;

/** Every change in a player's cash, as a short "+$50" / "-$50" that floats up from their row. */
function useCashFloaters(view: GameView): Record<string, Floater[]> {
  const [floaters, setFloaters] = useState<Record<string, Floater[]>>({});
  const prev = useRef<Record<string, number> | null>(null);
  const serial = useRef(0);
  const cashKey = view.players.map((p) => `${p.id}:${p.cash}`).join('|');
  useEffect(() => {
    const now: Record<string, number> = Object.fromEntries(view.players.map((p) => [p.id, p.cash]));
    const before = prev.current;
    prev.current = now;
    if (!before) return; // first render: nothing changed yet
    const added: Record<string, Floater[]> = {};
    for (const [id, cash] of Object.entries(now)) {
      const delta = cash - (before[id] ?? cash);
      if (delta !== 0) added[id] = [{ id: ++serial.current, delta }];
    }
    if (Object.keys(added).length === 0) return;
    const ids = new Set(Object.values(added).flat().map((f) => f.id));
    setFloaters((f) => {
      const next = { ...f };
      for (const [pid, list] of Object.entries(added)) next[pid] = [...(next[pid] ?? []), ...list];
      return next;
    });
    window.setTimeout(() => {
      setFloaters((f) => Object.fromEntries(Object.entries(f).map(([pid, list]) => [pid, list.filter((x) => !ids.has(x.id))])));
    }, FLOAT_MS);
  }, [cashKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return floaters;
}
