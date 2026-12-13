import { Coins, Dices, Gavel, Newspaper, ShieldCheck, ShoppingBag, TrendingUp } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  AUCTION_MIN_INCREMENT,
  CARDS,
  CASINO_MAX_BET,
  MAX_CARDS,
  REGIONS,
  availableCash,
  getEvent,
  tileDef,
  type CasinoMode,
  type EventApi,
  type GameView,
  type Pending,
} from '@brokedown/shared';
import { FLAGS } from '../lib/flags';
import { money } from '../lib/format';
import { api } from '../net/store';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { secondsLeft, useServerNow } from '../ui/useNow';
import { Die } from './Dice';
import { asState, playerById } from './helpers';

function Countdown({ view }: { view: GameView }) {
  const now = useServerNow(250, !!view.deadline);
  if (!view.deadline || view.deadline.playerId !== view.you) return null;
  const s = secondsLeft(view.deadline.at, now);
  return <span className={`ml-auto rounded-full px-2 py-0.5 text-xs font-bold tabular ${s <= 5 ? 'bg-danger/20 text-[#fda4af]' : 'bg-white/5 text-muted'}`}>{s}s</span>;
}

/** Decisions waiting on the local player, shown as a dialog. */
export function PendingDialog({ view }: { view: GameView }) {
  const p = view.pending;
  if (!p || p.playerId !== view.you || view.phase !== 'playing') return null;
  return <PendingBody key={p.id} view={view} pending={p} />;
}

function PendingBody({ view, pending }: { view: GameView; pending: Pending }) {
  const state = asState(view);
  const me = playerById(view, view.you);
  const cash = me ? availableCash(state, me.id) : 0;
  const [busy, setBusy] = useState(false);
  const act = async (a: Parameters<typeof api.act>[0]) => {
    setBusy(true);
    await api.act(a);
    setBusy(false);
  };
  const footerTimer = <Countdown view={view} />;

  switch (pending.kind) {
    case 'buy': {
      const def = tileDef(pending.tile);
      const price = def.price ?? 0;
      const bargain = me?.cards.find((c) => c.type === 'bargain');
      const canCard = bargain && !view.turn.cardsPlayed.includes(view.you ?? '');
      const region = def.region ? REGIONS[def.region] : undefined;
      return (
        <Modal
          title={<span className="flex items-center gap-2.5">{def.code && <img src={FLAGS[def.code]} alt="" className="h-6 w-8 rounded-sm object-cover shadow" />}Buy {def.name}?</span>}
          accent={region?.color ?? '#cbd5e1'}
          width="sm"
          footer={
            <>
              {footerTimer}
              <Button variant="ghost" disabled={busy} onClick={() => void act({ type: 'declineBuy' })}>
                {view.settings.auctions ? 'Pass (auction)' : 'Pass'}
              </Button>
              {canCard && (
                <Button variant="secondary" disabled={busy || cash < Math.floor(price / 2)} onClick={() => void act({ type: 'playCard', cardId: bargain.id })}>
                  Bargain: {money(Math.floor(price / 2))}
                </Button>
              )}
              <Button variant="primary" disabled={busy || cash < price} onClick={() => void act({ type: 'buy' })}>
                Buy for {money(price)}
              </Button>
            </>
          }
        >
          <div className="space-y-2 text-sm">
            <div className="flex justify-between"><span className="text-muted">Price</span><span className="font-semibold tabular">{money(price)}</span></div>
            {def.rents && <div className="flex justify-between"><span className="text-muted">Base rent</span><span className="font-semibold tabular">{money(def.rents[0] ?? 0)}</span></div>}
            {def.rents && <div className="flex justify-between"><span className="text-muted">With hotel</span><span className="font-semibold tabular">{money(def.rents[5] ?? 0)}</span></div>}
            <div className="flex justify-between"><span className="text-muted">Your cash</span><span className={`font-semibold tabular ${cash < price ? 'text-danger' : 'text-money'}`}>{money(cash)}</span></div>
            {cash < price && <p className="pt-1 text-xs text-faint">Not enough cash. You can mortgage or sell something first (click your properties on the board), or pass.</p>}
            {region && <p className="pt-1 text-xs text-faint">{region.name}: {region.tiles.map((t) => tileDef(t).name).join(', ')}.</p>}
          </div>
        </Modal>
      );
    }
    case 'eventChoice': {
      const event = getEvent(pending.eventId);
      const fakeApi = { state, player: me } as unknown as EventApi;
      return (
        <Modal title={<span className="flex items-center gap-2"><Newspaper size={18} className="text-[#93c5fd]" /> {event.title}</span>} accent="#60a5fa" width="sm" footer={footerTimer}>
          <p className="mb-4 text-sm leading-relaxed text-ink/90">{event.text}</p>
          <div className="space-y-2">
            {(event.options ?? []).map((o, i) => {
              const ok = !o.available || o.available(fakeApi);
              return (
                <Button key={i} block size="lg" variant={i === 0 ? 'gold' : 'secondary'} disabled={busy || !ok} onClick={() => void act({ type: 'chooseEventOption', option: i })}>
                  {o.label}
                </Button>
              );
            })}
          </div>
        </Modal>
      );
    }
    case 'blackMarket':
      return (
        <Modal title={<span className="flex items-center gap-2"><ShoppingBag size={18} className="text-[#c084fc]" /> Black Market</span>} accent="#c084fc" footer={<>{footerTimer}<Button variant="ghost" disabled={busy} onClick={() => void act({ type: 'blackMarketSkip' })}>Walk away</Button></>}>
          <p className="mb-3 text-sm text-muted">Pick one card. You hold {me?.cards.length ?? 0}/{MAX_CARDS}.</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {pending.offers.map((o, i) => (
              <div key={i} className="flex flex-col rounded-xl border border-line bg-panel-2 p-3">
                <div className="font-semibold">{CARDS[o.type].name}</div>
                <div className="mt-1 flex-1 text-xs leading-snug text-muted">{CARDS[o.type].description}</div>
                <Button size="sm" variant="primary" className="mt-3" disabled={busy || cash < o.price} onClick={() => void act({ type: 'blackMarketBuy', index: i })}>
                  Buy {money(o.price)}
                </Button>
              </div>
            ))}
          </div>
        </Modal>
      );
    case 'casino':
      return <CasinoDialog view={view} cash={cash} busy={busy} act={act} timer={footerTimer} />;
    case 'stock':
      return <StockDialog view={view} cash={cash} busy={busy} act={act} timer={footerTimer} />;
    case 'diceChoice':
      return (
        <Modal title={<span className="flex items-center gap-2"><Dices size={18} className="text-money" /> Lucky Dice: pick a roll</span>} accent="#22c55e" width="sm" footer={footerTimer}>
          <div className="grid grid-cols-2 gap-3">
            {pending.options.map((d, i) => {
              const target = (((me?.position ?? 0) + Math.max(1, d[0] + d[1] + (me?.rollMods.nudge ?? 0))) % 40 + 40) % 40;
              return (
                <button key={i} disabled={busy} onClick={() => void act({ type: 'chooseDice', index: i })} className="flex flex-col items-center gap-2 rounded-2xl border border-line bg-panel-2 p-4 transition hover:border-money/60 hover:bg-panel-3">
                  <div className="flex gap-2">
                    <Die value={d[0]} rollKey={`c${i}a`} size="38px" />
                    <Die value={d[1]} rollKey={`c${i}b`} size="38px" />
                  </div>
                  <div className="text-sm font-semibold">{d[0] + d[1]}{d[0] === d[1] ? ' · doubles' : ''}</div>
                  <div className="text-xs text-muted">Lands on {tileDef(target).name}</div>
                </button>
              );
            })}
          </div>
        </Modal>
      );
    case 'reaction': {
      const c = pending.context;
      const card = CARDS[pending.card];
      const what = c.kind === 'rent' ? `You owe ${money(c.amount)} rent to ${playerById(view, c.collectorId)?.name ?? 'someone'} for ${tileDef(c.tile).name}.` : c.kind === 'tax' ? `You owe the bank ${money(c.amount)} (${c.reason}).` : `A building on ${tileDef(c.tile).name} is about to be destroyed (${c.reason}).`;
      return (
        <Modal title={<span className="flex items-center gap-2"><ShieldCheck size={18} className="text-[#60a5fa]" /> Use {card.name}?</span>} accent="#60a5fa" width="sm" footer={<>{footerTimer}<Button variant="ghost" disabled={busy} onClick={() => void act({ type: 'reactionRespond', use: false })}>Don't use it</Button><Button variant="primary" disabled={busy} onClick={() => void act({ type: 'reactionRespond', use: true })}>Use {card.name}</Button></>}>
          <p className="text-sm leading-relaxed">{what}</p>
          <p className="mt-2 text-xs text-muted">{card.description} Using it counts as your one card this turn.</p>
        </Modal>
      );
    }
    case 'leaseBuyout': {
      const lease = view.leases.find((l) => l.id === pending.leaseId);
      if (!lease || lease.buyout === null) return null;
      return (
        <Modal title={`Buy ${tileDef(lease.tile).name}?`} accent="#a3e635" width="sm" footer={<>{footerTimer}<Button variant="ghost" disabled={busy} onClick={() => void act({ type: 'leaseBuyoutRespond', buy: false })}>Hand it back</Button><Button variant="gold" disabled={busy || cash < lease.buyout} onClick={() => void act({ type: 'leaseBuyoutRespond', buy: true })}>Buy for {money(lease.buyout)}</Button></>}>
          <p className="text-sm leading-relaxed">Your lease from {playerById(view, lease.ownerId)?.name} is complete. You can buy the property now for the agreed price, or hand it back.</p>
          {cash < lease.buyout && <p className="mt-2 text-xs text-faint">You need {money(lease.buyout - cash)} more. You can mortgage or sell something first.</p>}
        </Modal>
      );
    }
  }
}

function CasinoDialog({ cash, busy, act, timer }: { view: GameView; cash: number; busy: boolean; act: (a: Parameters<typeof api.act>[0]) => Promise<void>; timer: React.ReactNode }) {
  const max = Math.min(CASINO_MAX_BET, cash);
  const [amount, setAmount] = useState(Math.min(50, max));
  const modes: { mode: CasinoMode; label: string; odds: string }[] = [
    { mode: 'safe', label: 'Safe bet', odds: '60% · pays 1.5×' },
    { mode: 'flip', label: 'Coin flip', odds: '50% · pays 2×' },
    { mode: 'longshot', label: 'Long shot', odds: '20% · pays 5×' },
  ];
  return (
    <Modal title={<span className="flex items-center gap-2"><Coins size={18} className="text-[#f472b6]" /> Casino</span>} accent="#f472b6" width="sm" footer={<>{timer}<Button variant="ghost" disabled={busy} onClick={() => void act({ type: 'casinoSkip' })}>Walk away</Button></>}>
      <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">Bet: {money(amount)}</label>
      <input type="range" min={10} max={Math.max(10, max)} step={10} value={amount} onChange={(e) => setAmount(Number(e.target.value))} className="w-full accent-[#f472b6]" />
      <div className="mt-4 grid gap-2">
        {modes.map((m) => (
          <Button key={m.mode} block disabled={busy || max < 10} onClick={() => void act({ type: 'casinoBet', mode: m.mode, amount })}>
            <span className="flex w-full justify-between">
              <span>{m.label}</span>
              <span className="text-muted">{m.odds}</span>
            </span>
          </Button>
        ))}
      </div>
    </Modal>
  );
}

function StockDialog({ view, cash, busy, act, timer }: { view: GameView; cash: number; busy: boolean; act: (a: Parameters<typeof api.act>[0]) => Promise<void>; timer: React.ReactNode }) {
  const me = playerById(view, view.you);
  const price = view.stock.price;
  const [shares, setShares] = useState(1);
  const maxBuy = Math.floor(cash / price);
  const history = view.stock.history.slice(-20);
  const lo = Math.min(...history);
  const hi = Math.max(...history);
  const points = history.map((v, i) => `${(i / Math.max(1, history.length - 1)) * 100},${hi === lo ? 50 : 100 - ((v - lo) / (hi - lo)) * 100}`).join(' ');
  return (
    <Modal title={<span className="flex items-center gap-2"><TrendingUp size={18} className="text-[#34d399]" /> Stock Exchange</span>} accent="#34d399" width="sm" footer={<>{timer}<Button variant="primary" disabled={busy} onClick={() => void act({ type: 'stockDone' })}>Done</Button></>}>
      <div className="mb-3 flex items-end justify-between">
        <div>
          <div className="text-xs text-muted">World Index</div>
          <div className="font-display text-3xl font-bold tabular">{money(price)}</div>
        </div>
        <div className="text-right text-xs text-muted">
          You own <span className="font-semibold text-ink">{me?.shares ?? 0}</span> shares
          <div>worth {money((me?.shares ?? 0) * price)}</div>
        </div>
      </div>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="mb-4 h-20 w-full rounded-lg bg-panel-2">
        <polyline points={points} fill="none" stroke="#34d399" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="flex items-center gap-2">
        <input type="number" min={1} value={shares} onChange={(e) => setShares(Math.max(1, Math.floor(Number(e.target.value) || 1)))} className="h-10 w-24 rounded-lg border border-line-strong bg-bg px-3 font-semibold tabular outline-none" aria-label="Shares" />
        <Button variant="primary" disabled={busy || shares > maxBuy} onClick={() => void act({ type: 'stockBuy', shares })}>Buy {money(shares * price)}</Button>
        <Button disabled={busy || shares > (me?.shares ?? 0)} onClick={() => void act({ type: 'stockSell', shares })}>Sell</Button>
      </div>
      <p className="mt-2 text-xs text-faint">The price moves every round. You can also sell shares any time you're in debt.</p>
    </Modal>
  );
}

/** The live auction, shown to everyone. */
export function AuctionDialog({ view }: { view: GameView }) {
  const a = view.auction;
  const now = useServerNow(200, !!a);
  const [custom, setCustom] = useState('');
  useEffect(() => setCustom(''), [a?.id]);
  if (!a || view.phase !== 'playing') return null;
  const def = tileDef(a.tile);
  const me = playerById(view, view.you);
  const leader = playerById(view, a.highBidderId);
  const seller = playerById(view, a.sellerId);
  const minNext = a.highBidderId ? a.highBid + AUCTION_MIN_INCREMENT : a.minBid;
  const left = Math.max(0, (a.endsAt - now) / 1000);
  const inDebt = !!me && view.debts.some((d) => d.debtorId === me.id);
  const canBid = !!me && me.status === 'active' && a.sellerId !== me.id && a.highBidderId !== me.id && !inDebt;
  const bid = (amount: number) => void api.act({ type: 'bid', amount });
  const quick = [minNext, minNext + 40, minNext + 90].filter((v, i, arr) => arr.indexOf(v) === i);
  const region = def.region ? REGIONS[def.region] : undefined;

  return (
    <Modal title={<span className="flex items-center gap-2"><Gavel size={18} className="text-gold" /> Auction: {def.name}</span>} accent={region?.color ?? '#a3e635'} width="sm" onClose={undefined}>
      <div className="flex items-center gap-3">
        {def.code && <img src={FLAGS[def.code]} alt="" className="h-10 w-14 rounded object-cover shadow" />}
        <div className="text-sm text-muted">
          {seller ? `${seller.name} is selling` : 'Unclaimed property'} · list price {money(def.price ?? 0)}
          {view.tiles[a.tile]?.mortgaged && <div className="text-xs text-[#fda4af]">Mortgaged: the buyer takes over the mortgage</div>}
        </div>
      </div>
      <div className="my-4 rounded-2xl border border-gold/30 bg-gold/5 p-4 text-center">
        <div className="text-xs font-semibold uppercase tracking-wider text-muted">{leader ? 'Highest bid' : 'Starting bid'}</div>
        <div className="font-display text-4xl font-bold tabular text-ink">{money(leader ? a.highBid : a.minBid)}</div>
        <div className="mt-1 text-sm">{leader ? <span><span className="font-semibold" style={{ color: leader.color }}>{leader.id === view.you ? 'You' : leader.name}</span> {leader.id === view.you ? 'are' : 'is'} winning</span> : <span className="text-muted">No bids yet</span>}</div>
        <div className="mx-auto mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
          <div className="h-full rounded-full bg-gold transition-all duration-200" style={{ width: `${Math.min(100, (left / 10) * 100)}%` }} />
        </div>
        <div className="mt-1 text-xs tabular text-muted">{left.toFixed(1)}s left</div>
      </div>
      {canBid ? (
        <div className="space-y-2">
          <div className="grid grid-cols-3 gap-2">
            {quick.map((v) => (
              <Button key={v} variant="gold" disabled={me.cash < v} onClick={() => bid(v)}>
                {money(v)}
              </Button>
            ))}
          </div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const v = Math.floor(Number(custom));
              if (v >= minNext) bid(v);
            }}
          >
            <input value={custom} onChange={(e) => setCustom(e.target.value.replace(/[^0-9]/g, ''))} placeholder={`${minNext} or more`} inputMode="numeric" className="h-10 min-w-0 flex-1 rounded-lg border border-line-strong bg-bg px-3 font-semibold tabular outline-none focus:border-gold/70" aria-label="Custom bid" />
            <Button type="submit" disabled={!custom || Number(custom) < minNext || Number(custom) > me.cash}>Bid</Button>
          </form>
          <p className="text-center text-xs text-faint">Your cash: {money(me.cash)}</p>
        </div>
      ) : (
        <p className="text-center text-sm text-muted">
          {a.sellerId === view.you ? "It's your auction. Watch the bids come in." : a.highBidderId === view.you ? "You're the highest bidder. Hold on!" : inDebt ? "You can't bid while you're in debt." : 'Watching the auction.'}
        </p>
      )}
    </Modal>
  );
}

