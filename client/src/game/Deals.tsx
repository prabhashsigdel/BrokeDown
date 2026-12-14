import { ArrowLeftRight, Check, Key, Send, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  LEASE_MAX_ROUNDS,
  LEASE_MIN_ROUNDS,
  availableCash,
  leaseBuyOptionBlocker,
  leaseMinRent,
  propertiesOf,
  tileDef,
  transferBlocker,
  type GameView,
  type Lease,
  type Trade,
} from '@brokedown/shared';
import { FLAGS } from '../lib/flags';
import { money } from '../lib/format';
import { api } from '../net/store';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { useServerNow } from '../ui/useNow';
import { asState, playerById } from './helpers';

function TileChip({ tile, selected, disabled, reason, onToggle }: { tile: number; selected: boolean; disabled?: boolean; reason?: string | null; onToggle?: () => void }) {
  const def = tileDef(tile);
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onToggle}
      title={reason ?? undefined}
      className={`flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-xs transition ${selected ? 'border-money/70 bg-money/10' : 'border-line bg-panel-2/50 hover:border-line-strong'} disabled:cursor-not-allowed disabled:opacity-35`}
    >
      {def.code ? <img src={FLAGS[def.code]} alt="" className="h-3.5 w-5 rounded-[2px] object-cover" /> : <span className="h-3.5 w-5 rounded-[2px] bg-white/10" />}
      <span className="min-w-0 flex-1 truncate font-medium">{def.name}</span>
      <span className="tabular text-faint">{money(def.price ?? 0)}</span>
    </button>
  );
}

function CashInput({ value, onChange, max }: { value: number; onChange: (v: number) => void; max: number }) {
  return (
    <label className="mt-2 flex items-center gap-2 rounded-lg border border-line bg-bg/60 px-2">
      <span className="text-sm text-faint">$</span>
      <input
        type="number"
        min={0}
        max={max}
        step={10}
        value={value || ''}
        placeholder="0"
        onChange={(e) => onChange(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
        className="h-9 w-full bg-transparent text-sm font-semibold tabular outline-none"
      />
      <span className="whitespace-nowrap text-[10px] text-faint">max {money(max)}</span>
    </label>
  );
}

export function TradeModal({ view, initialWith, initialTile = null, prefill, onClose, onSent }: { view: GameView; initialWith: string | null; initialTile?: number | null; prefill?: Trade; onClose: () => void; onSent?: () => void }) {
  const state = asState(view);
  const me = playerById(view, view.you);
  const others = view.players.filter((p) => p.status === 'active' && p.id !== view.you);
  const [withId, setWithId] = useState<string>(initialWith ?? others[0]?.id ?? '');
  // Opened from a property window: put that property in the trade already.
  const tileIsMine = initialTile !== null && view.tiles[initialTile]?.owner === view.you;
  const [give, setGive] = useState<number[]>(prefill?.requestTiles ?? (initialTile !== null && tileIsMine ? [initialTile] : []));
  const [get, setGet] = useState<number[]>(prefill?.offerTiles ?? (initialTile !== null && !tileIsMine ? [initialTile] : []));
  const [giveCash, setGiveCash] = useState(prefill?.requestCash ?? 0);
  const [getCash, setGetCash] = useState(prefill?.offerCash ?? 0);
  const partner = playerById(view, withId);
  if (!me) return null;
  const mine = propertiesOf(state, me.id);
  const theirs = partner ? propertiesOf(state, partner.id) : [];
  const toggle = (list: number[], set: (v: number[]) => void, t: number) => set(list.includes(t) ? list.filter((x) => x !== t) : [...list, t]);
  const myCash = availableCash(state, me.id);
  const theirCash = partner ? availableCash(state, partner.id) : 0;
  const empty = give.length === 0 && get.length === 0 && giveCash === 0 && getCash === 0;
  const invalid = giveCash > myCash ? 'You do not have that much cash' : getCash > theirCash ? `${partner?.name} does not have that much cash` : empty ? 'Add something to the trade' : null;

  const send = async () => {
    if (!partner) return;
    const ok = await api.act({ type: 'proposeTrade', toId: partner.id, offerCash: giveCash, offerTiles: give, requestCash: getCash, requestTiles: get });
    if (ok) {
      onSent?.();
      onClose();
    }
  };

  return (
    <Modal
      title={<span className="flex items-center gap-2"><ArrowLeftRight size={18} /> Propose a trade</span>}
      onClose={onClose}
      width="lg"
      footer={
        <>
          {invalid && <span className="mr-auto text-xs text-faint">{invalid}</span>}
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon={<Send size={15} />} disabled={!!invalid || !partner} onClick={() => void send()}>
            Send offer
          </Button>
        </>
      }
    >
      <div className="mb-4 flex flex-wrap gap-2">
        {others.map((p) => (
          <button
            key={p.id}
            onClick={() => {
              setWithId(p.id);
              setGet([]);
              setGetCash(0);
            }}
            className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-semibold transition ${withId === p.id ? 'border-white/60 bg-panel-3' : 'border-line text-muted hover:text-ink'}`}
          >
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: p.color }} /> {p.name}
          </button>
        ))}
        {others.length === 0 && <span className="text-sm text-muted">Nobody to trade with.</span>}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">You give</h3>
          <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
            {mine.length === 0 && <p className="text-xs text-faint">You own no properties.</p>}
            {mine.map((t) => {
              const reason = transferBlocker(state, me.id, t);
              return <TileChip key={t} tile={t} selected={give.includes(t)} disabled={!!reason} reason={reason} onToggle={() => toggle(give, setGive, t)} />;
            })}
          </div>
          <CashInput value={giveCash} onChange={setGiveCash} max={myCash} />
        </div>
        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">You get{partner ? ` from ${partner.name}` : ''}</h3>
          <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
            {partner && theirs.length === 0 && <p className="text-xs text-faint">{partner.name} owns no properties.</p>}
            {partner &&
              theirs.map((t) => {
                const reason = transferBlocker(state, partner.id, t);
                return <TileChip key={t} tile={t} selected={get.includes(t)} disabled={!!reason} reason={reason?.replace('You do not', `${partner.name} does not`) ?? null} onToggle={() => toggle(get, setGet, t)} />;
              })}
          </div>
          <CashInput value={getCash} onChange={setGetCash} max={theirCash} />
        </div>
      </div>
      <p className="mt-4 text-xs text-faint">Properties with buildings in their country, leased properties and properties being auctioned can't be traded.</p>
    </Modal>
  );
}

export function LeaseModal({ view, tile, onClose }: { view: GameView; tile: number; onClose: () => void }) {
  const def = tileDef(tile);
  const price = def.price ?? 0;
  const min = leaseMinRent(tile);
  const others = view.players.filter((p) => p.status === 'active' && p.id !== view.you);
  const [tenantId, setTenantId] = useState(others[0]?.id ?? '');
  const [rent, setRent] = useState(Math.max(min, Math.ceil(price / 5 / 10) * 10));
  const [rounds, setRounds] = useState(5);
  const [wantsBuyout, setWantsBuyout] = useState(false);
  const [buyout, setBuyout] = useState(Math.max(0, price - rent * 5));
  // A buy option could split the region, so it is only allowed while the region has no buildings.
  const buyoutBlocker = leaseBuyOptionBlocker(asState(view), tile);
  const withBuyout = wantsBuyout && !buyoutBlocker;
  const total = rent * rounds + (withBuyout ? buyout : 0);
  const invalid = rent < min ? `Rent must be at least ${money(min)} per round` : withBuyout && total < price ? `Payments + buy price must reach at least ${money(price)}` : !tenantId ? 'Pick a tenant' : null;

  const send = async () => {
    const ok = await api.act({ type: 'proposeLease', toId: tenantId, tile, rent, rounds, buyout: withBuyout ? buyout : null });
    if (ok) onClose();
  };

  return (
    <Modal
      title={<span className="flex items-center gap-2"><Key size={18} /> Lease {def.name}</span>}
      onClose={onClose}
      footer={
        <>
          {invalid && <span className="mr-auto text-xs text-faint">{invalid}</span>}
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="gold" icon={<Send size={15} />} disabled={!!invalid} onClick={() => void send()}>
            Send lease offer
          </Button>
        </>
      }
    >
      <p className="mb-4 text-sm text-muted">The tenant collects the rent when anyone lands here, and pays you a fixed amount at the start of each of their turns.</p>
      <div className="space-y-4">
        <div>
          <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted">Tenant</div>
          <div className="flex flex-wrap gap-2">
            {others.map((p) => (
              <button key={p.id} onClick={() => setTenantId(p.id)} className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-semibold transition ${tenantId === p.id ? 'border-white/60 bg-panel-3' : 'border-line text-muted hover:text-ink'}`}>
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: p.color }} /> {p.name}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">Rent per round</span>
            <input type="number" min={min} step={5} value={rent} onChange={(e) => setRent(Math.max(0, Math.floor(Number(e.target.value) || 0)))} className="h-11 w-full rounded-xl border border-line-strong bg-bg px-3 font-display text-lg font-semibold tabular outline-none focus:border-gold/70" />
            <span className="mt-1 block text-xs text-faint">Minimum {money(min)} (10% of the price)</span>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">Length: {rounds} rounds</span>
            <input type="range" min={LEASE_MIN_ROUNDS} max={LEASE_MAX_ROUNDS} value={rounds} onChange={(e) => setRounds(Number(e.target.value))} className="mt-3 w-full accent-[#a3e635]" />
          </label>
        </div>
        <div className="rounded-xl border border-line bg-panel-2/50 p-3">
          <label className={`flex items-center gap-2 text-sm font-semibold ${buyoutBlocker ? 'cursor-not-allowed text-faint' : ''}`}>
            <input type="checkbox" checked={withBuyout} disabled={!!buyoutBlocker} onChange={(e) => setWantsBuyout(e.target.checked)} aria-describedby={buyoutBlocker ? 'lease-buyout-blocker' : undefined} className="h-4 w-4 accent-[#a3e635] disabled:cursor-not-allowed" />
            Add a buy option at the end
          </label>
          {buyoutBlocker && (
            <p id="lease-buyout-blocker" className="mt-1 text-xs text-faint">
              {buyoutBlocker}. A buy option can take a city out of its country, so that country can't have buildings while one exists.
            </p>
          )}
          {withBuyout && (
            <div className="mt-2">
              <input type="number" min={0} step={10} value={buyout} onChange={(e) => setBuyout(Math.max(0, Math.floor(Number(e.target.value) || 0)))} className="h-10 w-full rounded-lg border border-line-strong bg-bg px-3 font-semibold tabular outline-none focus:border-gold/70" />
              <p className="mt-1 text-xs text-faint">After the last payment, the tenant can buy the property for this price or hand it back.</p>
            </div>
          )}
        </div>
        <div className="flex justify-between rounded-xl bg-gold/10 px-3 py-2 text-sm">
          <span className="text-muted">You receive in total</span>
          <span className="font-display font-bold tabular text-ink">{money(total)}</span>
        </div>
      </div>
    </Modal>
  );
}

function TradeSummary({ view, trade, forMe }: { view: GameView; trade: Trade; forMe: boolean }) {
  const from = playerById(view, trade.fromId);
  const to = playerById(view, trade.toId);
  const giveTiles = forMe ? trade.requestTiles : trade.offerTiles;
  const getTiles = forMe ? trade.offerTiles : trade.requestTiles;
  const giveCash = forMe ? trade.requestCash : trade.offerCash;
  const getCash = forMe ? trade.offerCash : trade.requestCash;
  const line = (tiles: number[], cash: number) => [...tiles.map((t) => tileDef(t).name), ...(cash > 0 ? [money(cash)] : [])].join(', ') || 'nothing';
  return (
    <div className="text-xs leading-relaxed">
      <div className="mb-1 font-semibold text-ink">{forMe ? `${from?.name} offers you a trade` : `Your offer to ${to?.name}`}</div>
      <div><span className="text-faint">You give:</span> {line(giveTiles, giveCash)}</div>
      <div><span className="text-faint">You get:</span> {line(getTiles, getCash)}</div>
    </div>
  );
}

function LeaseSummary({ view, lease, forMe }: { view: GameView; lease: Lease; forMe: boolean }) {
  const owner = playerById(view, lease.ownerId);
  const tenant = playerById(view, lease.tenantId);
  return (
    <div className="text-xs leading-relaxed">
      <div className="mb-1 font-semibold text-ink">{forMe ? `${owner?.name} offers you a lease` : `Your lease offer to ${tenant?.name}`}</div>
      <div>
        {tileDef(lease.tile).name}: {money(lease.rent)}/round for {lease.rounds} rounds
        {lease.buyout !== null ? `, then buy for ${money(lease.buyout)} if you want` : ''}.
      </div>
      {forMe && <div className="text-faint">You'd collect the rent whenever someone lands there.</div>}
    </div>
  );
}

export function OffersPanel({ view, onCounter }: { view: GameView; onCounter: (t: Trade) => void }) {
  const incomingTrades = view.trades.filter((t) => t.toId === view.you);
  const outgoingTrades = view.trades.filter((t) => t.fromId === view.you);
  const incomingLeases = view.leases.filter((l) => l.status === 'offered' && l.tenantId === view.you);
  const outgoingLeases = view.leases.filter((l) => l.status === 'offered' && l.ownerId === view.you);
  const count = incomingTrades.length + outgoingTrades.length + incomingLeases.length + outgoingLeases.length;
  if (count === 0) return null;

  return (
    <div className="space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">Offers</h3>
      {incomingTrades.map((t) => (
        <div key={t.id} className="animate-pop rounded-xl border border-money/40 bg-money/5 p-3">
          <TradeSummary view={view} trade={t} forMe />
          <div className="mt-2 flex gap-2">
            <Button size="sm" variant="primary" icon={<Check size={14} />} onClick={() => void api.act({ type: 'respondTrade', tradeId: t.id, accept: true })}>Accept</Button>
            <Button size="sm" icon={<ArrowLeftRight size={14} />} onClick={() => onCounter(t)}>Counter</Button>
            <Button size="sm" variant="ghost" icon={<X size={14} />} onClick={() => void api.act({ type: 'respondTrade', tradeId: t.id, accept: false })}>Decline</Button>
          </div>
        </div>
      ))}
      {incomingLeases.map((l) => (
        <div key={l.id} className="animate-pop rounded-xl border border-gold/40 bg-gold/5 p-3">
          <LeaseSummary view={view} lease={l} forMe />
          <div className="mt-2 flex gap-2">
            <Button size="sm" variant="gold" icon={<Check size={14} />} onClick={() => void api.act({ type: 'respondLease', leaseId: l.id, accept: true })}>Accept</Button>
            <Button size="sm" variant="ghost" icon={<X size={14} />} onClick={() => void api.act({ type: 'respondLease', leaseId: l.id, accept: false })}>Decline</Button>
          </div>
        </div>
      ))}
      {outgoingTrades.map((t) => (
        <div key={t.id} className="rounded-xl border border-line bg-panel-2/50 p-3">
          <TradeSummary view={view} trade={t} forMe={false} />
          <div className="mt-2 flex items-center justify-between">
            <span className="text-[11px] text-faint">Waiting for a reply…</span>
            <Button size="sm" variant="ghost" onClick={() => void api.act({ type: 'cancelTrade', tradeId: t.id })}>Cancel</Button>
          </div>
        </div>
      ))}
      {outgoingLeases.map((l) => (
        <div key={l.id} className="rounded-xl border border-line bg-panel-2/50 p-3">
          <LeaseSummary view={view} lease={l} forMe={false} />
          <div className="mt-2 flex items-center justify-between">
            <span className="text-[11px] text-faint">Waiting for a reply…</span>
            <Button size="sm" variant="ghost" onClick={() => void api.act({ type: 'cancelLeaseOffer', leaseId: l.id })}>Cancel</Button>
          </div>
        </div>
      ))}
    </div>
  );
}


/** How long an incoming trade can sit unanswered before we remind the player once. */
const TRADE_REMINDER_MS = 60_000;

/**
 * Pops up a trade offer the moment it arrives. Only one popup at a time: offers that
 * arrive while one is open just wait in the Offers panel. An offer left unanswered for
 * a minute pops up once more as a reminder.
 */
export function IncomingTradePopup({ view, paused, onCounter }: { view: GameView; paused: boolean; onCounter: (t: Trade) => void }) {
  const incoming = view.trades.filter((t) => t.toId === view.you).sort((a, b) => a.createdAt - b.createdAt);
  const [popup, setPopup] = useState<{ id: string; reminder: boolean } | null>(null);
  const known = useRef<Set<string> | null>(null);
  const reminded = useRef(new Set<string>());
  const now = useServerNow(2000, incoming.length > 0);
  const ids = incoming.map((t) => t.id).join('|');

  // New offers: pop up the first one if nothing is open; the rest wait in the Offers panel.
  useEffect(() => {
    const seen = known.current;
    known.current = new Set(incoming.map((t) => t.id));
    if (!seen) return; // offers that were already there when the game loaded don't pop up
    const fresh = incoming.filter((t) => !seen.has(t.id));
    if (fresh.length > 0) setPopup((p) => p ?? { id: fresh[0]!.id, reminder: false });
    // Close the popup if its offer was answered, cancelled or became invalid.
    setPopup((p) => (p && !incoming.some((t) => t.id === p.id) ? null : p));
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps

  // One reminder per offer after a minute without an answer.
  useEffect(() => {
    if (popup) return;
    const due = incoming.find((t) => now - t.createdAt >= TRADE_REMINDER_MS && !reminded.current.has(t.id));
    if (!due) return;
    reminded.current.add(due.id);
    setPopup({ id: due.id, reminder: true });
  }, [now, popup, ids]); // eslint-disable-line react-hooks/exhaustive-deps

  const trade = popup ? incoming.find((t) => t.id === popup.id) : undefined;
  if (!trade || paused) return null;
  const from = playerById(view, trade.fromId);
  const close = () => setPopup(null);
  const respond = (accept: boolean) => {
    close();
    void api.act({ type: 'respondTrade', tradeId: trade.id, accept });
  };
  return (
    <Modal
      title={
        <span className="flex items-center gap-2">
          <ArrowLeftRight size={18} className="text-lime" /> {popup?.reminder ? 'You have a pending trade request' : `Trade offer from ${from?.name ?? 'a player'}`}
        </span>
      }
      onClose={close}
      width="md"
      footer={
        <>
          <Button variant="ghost" className="mr-auto" onClick={close}>
            Later
          </Button>
          <Button variant="ghost" icon={<X size={15} />} onClick={() => respond(false)}>
            Decline
          </Button>
          <Button
            icon={<ArrowLeftRight size={15} />}
            onClick={() => {
              close();
              onCounter(trade);
            }}
          >
            Counter
          </Button>
          <Button variant="primary" icon={<Check size={15} />} onClick={() => respond(true)}>
            Accept
          </Button>
        </>
      }
    >
      <TradeSummary view={view} trade={trade} forMe />
      {incoming.length > 1 && <p className="mt-3 text-xs text-muted">{incoming.length - 1} more offer{incoming.length > 2 ? 's' : ''} waiting in the Offers panel.</p>}
    </Modal>
  );
}
