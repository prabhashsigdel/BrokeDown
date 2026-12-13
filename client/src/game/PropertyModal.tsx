import { ArrowLeftRight, Gavel, Hammer, Home, Key, Landmark, Trash2, Undo2 } from 'lucide-react';
import { useState } from 'react';
import {
  AIRPORT_RENTS,
  ENERGY_MULTIPLIERS,
  LEASE_TERMINATION_MULT,
  REGIONS,
  activeEffects,
  auctionFloor,
  bankSellValue,
  buildBlocker,
  buildCost,
  calcRent,
  demolishBlocker,
  demolishRefund,
  groupOf,
  isOwnable,
  leaseBlocker,
  mortgageBlocker,
  mortgageValue,
  tileDef,
  transferBlocker,
  unmortgageBlocker,
  unmortgageCost,
  type GameView,
} from '@brokedown/shared';
import { FLAGS } from '../lib/flags';
import { money } from '../lib/format';
import { api } from '../net/store';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { asState, playerById } from './helpers';
import { ui } from './uiStore';

const DESCRIPTIONS: Record<string, string> = {
  start: 'Collect your salary every time you pass or land here, plus an ability card if you hold fewer than 3.',
  detained: 'Just visiting, unless you were sent here. Detained players can pay $50, use a Lawyer, or roll doubles to leave.',
  summit: 'A safe spot. Nothing happens here.',
  deported: 'Go straight to Detained.',
  news: 'Draw a World News event: some good, some bad, some make you choose.',
  blackMarket: 'Buy an ability card from three random offers.',
  casino: 'Optional bet: safe (60% for 1.5×), coin flip (50% for 2×) or long shot (20% for 5×). Max $300.',
  stock: 'Buy or sell shares of the World Index. Its price moves every round.',
  tax: 'Pay the bank. Tax Haven cards and election years can save you.',
};

function ActionRow({ label, cta, detail, icon, onClick, blocker, variant = 'secondary' }: { label: string; cta: string; detail?: string; icon: React.ReactNode; onClick: () => void; blocker: string | null; variant?: 'secondary' | 'primary' | 'danger' | 'gold' }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-panel-2/50 px-3 py-2">
      <div className="min-w-0">
        <div className="text-sm font-semibold">{label}</div>
        <div className="truncate text-xs text-muted">{blocker ?? detail}</div>
      </div>
      <Button size="sm" variant={variant} icon={icon} disabled={!!blocker} onClick={onClick}>
        {cta}
      </Button>
    </div>
  );
}

export function PropertyModal({ view, tile, onClose }: { view: GameView; tile: number; onClose: () => void }) {
  const state = asState(view);
  const def = tileDef(tile);
  const ts = view.tiles[tile];
  const me = playerById(view, view.you);
  const owner = playerById(view, ts?.owner);
  const lease = ts?.leaseId ? view.leases.find((l) => l.id === ts.leaseId) : undefined;
  const tenant = playerById(view, lease?.tenantId);
  const region = def.region ? REGIONS[def.region] : undefined;
  const iOwn = !!me && ts?.owner === me.id;
  const inDebt = !!me && view.debts.some((d) => d.debtorId === me.id);
  const canManage = !!me && me.status === 'active' && view.phase === 'playing' && (inDebt || (view.turn.playerId === me.id && (!view.pending || view.pending.playerId === me.id)));
  const manageNote = canManage ? null : 'You can manage property on your turn';
  const [auctionPrice, setAuctionPrice] = useState<number>(isOwnable(tile) ? auctionFloor(state, tile) : 0);
  const [auctionOpen, setAuctionOpen] = useState(false);
  const tileEffects = activeEffects(state).filter((e) => {
    if (e.kind !== 'rentMult' || !e.scope) return false;
    const s = e.scope;
    return s.kind === 'all' ? isOwnable(tile) : s.kind === 'region' ? def.region === s.region : s.kind === 'tile' ? s.tile === tile : def.type === s.tileType;
  });

  const run = async (action: Parameters<typeof api.act>[0]) => {
    await api.act(action);
  };

  const title = (
    <span className="flex items-center gap-2.5">
      {def.code && <img src={FLAGS[def.code]} alt="" className="h-6 w-8 rounded-sm object-cover shadow" />}
      {def.name}
    </span>
  );

  if (!isOwnable(tile)) {
    return (
      <Modal title={title} onClose={onClose} width="sm">
        <p className="text-sm leading-relaxed text-muted">{DESCRIPTIONS[def.type] ?? ''}</p>
        {def.type === 'tax' && <p className="mt-3 font-display text-2xl font-bold text-[#fb7185]">{money(def.taxAmount ?? 0)}</p>}
        {def.type === 'stock' && (
          <p className="mt-3 text-sm">
            Current price: <span className="font-display text-xl font-bold text-money">{money(view.stock.price)}</span>
            {me && me.shares > 0 && <span className="ml-2 text-muted">You own {me.shares} shares</span>}
          </p>
        )}
      </Modal>
    );
  }

  const price = def.price ?? 0;
  const currentRent = owner ? calcRent(state, tile, 7) : 0;

  return (
    <Modal title={title} onClose={onClose} accent={region?.color ?? (def.type === 'airport' ? '#cbd5e1' : '#fbbf24')}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="text-muted">{region ? `${region.name} region` : def.type === 'airport' ? 'Airport' : 'Energy company'}</span>
          {owner ? (
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: owner.color }} /> Owned by {owner.id === view.you ? 'you' : owner.name}
              {ts?.mortgaged && <span className="ml-1 rounded bg-danger/20 px-1.5 text-xs text-[#fda4af]">Mortgaged</span>}
            </span>
          ) : (
            <span className="font-semibold text-money">For sale · {money(price)}</span>
          )}
        </div>

        {lease && tenant && (
          <div className="rounded-xl border border-gold/30 bg-gold/5 px-3 py-2 text-sm">
            <div className="flex items-center gap-1.5 font-semibold text-gold">
              <Key size={14} /> Leased to {tenant.id === view.you ? 'you' : tenant.name}
            </div>
            <div className="mt-0.5 text-xs text-muted">
              {money(lease.rent)}/round · {lease.paymentsMade}/{lease.rounds} paid
              {lease.buyout !== null && ` · buy option ${money(lease.buyout)}`}. The tenant collects the rent.
            </div>
          </div>
        )}

        {/* Rent table */}
        <div className="overflow-hidden rounded-xl border border-line">
          <table className="w-full text-sm">
            <tbody>
              {def.type === 'country' &&
                (def.rents ?? []).map((r, lvl) => {
                  const label = lvl === 0 ? 'Rent' : lvl === 5 ? 'With hotel' : `With ${lvl} house${lvl > 1 ? 's' : ''}`;
                  const active = owner && ts?.level === lvl;
                  return (
                    <tr key={lvl} className={active ? 'bg-money/10' : 'odd:bg-white/[0.02]'}>
                      <td className="px-3 py-1.5 text-muted">{label}</td>
                      <td className="px-3 py-1.5 text-right font-semibold tabular">
                        {money(r)}
                        {lvl === 0 && <span className="ml-1 text-xs font-normal text-faint">(×2 with full region)</span>}
                      </td>
                    </tr>
                  );
                })}
              {def.type === 'airport' &&
                AIRPORT_RENTS.map((r, i) => (
                  <tr key={i} className="odd:bg-white/[0.02]">
                    <td className="px-3 py-1.5 text-muted">Own {i + 1} airport{i ? 's' : ''}</td>
                    <td className="px-3 py-1.5 text-right font-semibold tabular">{money(r)}</td>
                  </tr>
                ))}
              {def.type === 'energy' &&
                ENERGY_MULTIPLIERS.map((m, i) => (
                  <tr key={i} className="odd:bg-white/[0.02]">
                    <td className="px-3 py-1.5 text-muted">Own {i + 1} energy compan{i ? 'ies' : 'y'}</td>
                    <td className="px-3 py-1.5 text-right font-semibold tabular">dice × {m}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
          {owner && (
            <div className="rounded-lg bg-panel-2 px-2.5 py-2">
              <div className="text-faint">Rent now{def.type === 'energy' ? ' (roll 7)' : ''}</div>
              <div className="font-display text-base font-bold tabular text-money">{money(currentRent)}</div>
            </div>
          )}
          {def.houseCost !== undefined && (
            <div className="rounded-lg bg-panel-2 px-2.5 py-2">
              <div className="text-faint">Building</div>
              <div className="font-semibold tabular">{money(buildCost(state, tile))}</div>
            </div>
          )}
          <div className="rounded-lg bg-panel-2 px-2.5 py-2">
            <div className="text-faint">Mortgage</div>
            <div className="font-semibold tabular">{money(mortgageValue(tile))}</div>
          </div>
          <div className="rounded-lg bg-panel-2 px-2.5 py-2">
            <div className="text-faint">Bank buys at</div>
            <div className="font-semibold tabular">{money(Math.floor((price * 60) / 100))}</div>
          </div>
        </div>

        {tileEffects.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {tileEffects.map((e) => (
              <span key={e.id} className="rounded-full border border-gold/30 bg-gold/10 px-2 py-0.5 text-xs font-semibold text-gold">
                {e.label}
              </span>
            ))}
          </div>
        )}

        {/* Owner actions */}
        {iOwn && me && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">Manage</h3>
            {manageNote && <p className="text-xs text-faint">{manageNote}</p>}
            {def.type === 'country' && (
              <>
                <ActionRow label="Build a house" cta="Build" detail={`Costs ${money(buildCost(state, tile))}`} icon={<Home size={14} />} variant="primary" blocker={manageNote ?? buildBlocker(state, me.id, tile)} onClick={() => void run({ type: 'build', tile })} />
                <ActionRow label="Demolish a building" cta="Demolish" detail={`Refunds ${money(demolishRefund(tile))} (60%)`} icon={<Hammer size={14} />} blocker={manageNote ?? demolishBlocker(state, me.id, tile)} onClick={() => void run({ type: 'demolish', tile })} />
              </>
            )}
            {ts?.mortgaged ? (
              <ActionRow label="Lift mortgage" cta="Lift" detail={`Costs ${money(unmortgageCost(tile))}`} icon={<Undo2 size={14} />} blocker={manageNote ?? unmortgageBlocker(state, me.id, tile)} onClick={() => void run({ type: 'unmortgage', tile })} />
            ) : (
              <ActionRow label="Mortgage" cta="Mortgage" detail={`Get ${money(mortgageValue(tile))} now; no rent while mortgaged`} icon={<Landmark size={14} />} blocker={manageNote ?? mortgageBlocker(state, me.id, tile)} onClick={() => void run({ type: 'mortgage', tile })} />
            )}
            <ActionRow label="Sell to bank" cta="Sell" detail={`Get ${money(bankSellValue(state, tile))}`} icon={<Trash2 size={14} />} variant="danger" blocker={manageNote ?? transferBlocker(state, me.id, tile)} onClick={() => void run({ type: 'sellToBank', tile })} />
            <ActionRow
              label="Auction it"
              cta="Auction"
              detail={`Minimum ${money(auctionFloor(state, tile))}`}
              icon={<Gavel size={14} />}
              variant="gold"
              blocker={manageNote ?? (view.turn.auctionsStarted.includes(me.id) ? 'One auction per turn' : view.auction ? 'Another auction is running' : transferBlocker(state, me.id, tile))}
              onClick={() => setAuctionOpen(true)}
            />
            <ActionRow
              label="Trade it"
              cta="Trade"
              detail="Offer it to another player for cash or properties"
              icon={<ArrowLeftRight size={14} />}
              blocker={transferBlocker(state, me.id, tile)}
              onClick={() => ui.openTrade(null, tile)}
            />
            {!lease && (
              <ActionRow label="Lease it out" cta="Lease" detail="Fixed rent per round, optional buy price" icon={<Key size={14} />} blocker={leaseBlocker(state, me.id, tile)} onClick={() => ui.openLease(tile)} />
            )}
            {lease && lease.status === 'active' && (
              <ActionRow label="End lease early" cta="End lease" detail={`Pay ${tenant?.name ?? 'the tenant'} ${money(lease.rent * LEASE_TERMINATION_MULT)}`} icon={<Key size={14} />} variant="danger" blocker={manageNote} onClick={() => void run({ type: 'terminateLease', leaseId: lease.id })} />
            )}
          </div>
        )}

        {/* Tenant actions */}
        {lease && me && lease.tenantId === me.id && lease.status === 'active' && (
          <ActionRow label="End lease early" cta="End lease" detail={`Pay ${owner?.name ?? 'the owner'} ${money(lease.rent * LEASE_TERMINATION_MULT)}`} icon={<Key size={14} />} variant="danger" blocker={manageNote} onClick={() => void run({ type: 'terminateLease', leaseId: lease.id })} />
        )}

        {/* Trade */}
        {owner && me && owner.id !== me.id && me.status === 'active' && view.phase === 'playing' && (
          <Button block icon={<ArrowLeftRight size={16} />} onClick={() => ui.openTrade(owner.id, tile)}>
            Ask {owner.name} to trade it
          </Button>
        )}

        {def.type === 'country' && region && (
          <p className="text-xs text-faint">
            Region: {groupOf(tile).map((i) => tileDef(i).name).join(', ')}. Own all of them to double the base rent and build.
          </p>
        )}
      </div>

      {auctionOpen && me && (
        <Modal title={`Auction ${def.name}`} onClose={() => setAuctionOpen(false)} width="sm" footer={<><Button variant="ghost" onClick={() => setAuctionOpen(false)}>Cancel</Button><Button variant="gold" icon={<Gavel size={15} />} disabled={auctionPrice < auctionFloor(state, tile)} onClick={() => { setAuctionOpen(false); onClose(); void run({ type: 'startAuction', tile, minPrice: auctionPrice }); }}>Start auction</Button></>}>
          <p className="mb-3 text-sm text-muted">Everyone else can bid for 10 seconds. If nobody meets your minimum, you keep it. You can start one auction per turn.</p>
          <label className="block text-xs font-semibold uppercase tracking-wider text-muted">Minimum price</label>
          <input type="number" min={auctionFloor(state, tile)} step={10} value={auctionPrice} onChange={(e) => setAuctionPrice(Math.floor(Number(e.target.value) || 0))} className="mt-1.5 h-11 w-full rounded-xl border border-line-strong bg-bg px-3 font-display text-lg font-semibold tabular outline-none focus:border-gold/70" />
          <p className="mt-1.5 text-xs text-faint">At least {money(auctionFloor(state, tile))}{ts?.mortgaged ? ' (price minus the mortgage the buyer takes over)' : ' (the original price)'}.</p>
        </Modal>
      )}
    </Modal>
  );
}
