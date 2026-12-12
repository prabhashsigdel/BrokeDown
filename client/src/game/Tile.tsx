import { Building2, Coins, Ghost, Key, Landmark, Newspaper, Plane, Plug, Shield, ShoppingBag, Sparkles, TrendingUp, Zap } from 'lucide-react';
import { REGIONS, activeEffects, tileDef, type Effect, type GameView } from '@brokedown/shared';
import { FLAGS } from '../lib/flags';
import { money } from '../lib/format';
import { asState, playerById } from './helpers';
import { gridPos, type Side } from './layout';

const BAND_POS: Record<Exclude<Side, 'corner'>, string> = {
  bottom: 'top-0 inset-x-0 h-[16%]',
  top: 'bottom-0 inset-x-0 h-[16%]',
  left: 'right-0 inset-y-0 w-[16%]',
  right: 'left-0 inset-y-0 w-[16%]',
};

function tileEffects(view: GameView, index: number): { boosted: boolean; reduced: boolean; haunted: boolean } {
  const def = tileDef(index);
  let boosted = false;
  let reduced = false;
  let haunted = false;
  for (const e of activeEffects(asState(view)) as Effect[]) {
    if (e.kind !== 'rentMult' || !e.scope) continue;
    const s = e.scope;
    const applies = s.kind === 'all' ? def.price !== undefined : s.kind === 'region' ? def.region === s.region : s.kind === 'tile' ? s.tile === index : def.type === s.tileType;
    if (!applies) continue;
    if (e.label.startsWith('Haunted')) haunted = true;
    else if ((e.mult ?? 1) > 1) boosted = true;
    else if ((e.mult ?? 1) < 1) reduced = true;
  }
  return { boosted, reduced, haunted };
}

function SpecialIcon({ type, size }: { type: string; size: number }) {
  switch (type) {
    case 'airport':
      return <Plane size={size} />;
    case 'energy':
      return <Zap size={size} />;
    case 'tax':
      return <Landmark size={size} />;
    case 'news':
      return <Newspaper size={size} />;
    case 'blackMarket':
      return <ShoppingBag size={size} />;
    case 'casino':
      return <Coins size={size} />;
    case 'stock':
      return <TrendingUp size={size} />;
    default:
      return <Plug size={size} />;
  }
}

const SPECIAL_COLOR: Record<string, string> = {
  news: '#60a5fa',
  blackMarket: '#c084fc',
  casino: '#f472b6',
  stock: '#34d399',
  tax: '#fb7185',
  airport: '#cbd5e1',
  energy: '#fbbf24',
};

const CORNER_STYLE: Record<number, { label: string; sub: string; color: string; icon: typeof Sparkles }> = {
  0: { label: 'START', sub: 'Collect salary', color: '#22c55e', icon: Sparkles },
  10: { label: 'DETAINED', sub: 'Just visiting', color: '#f97316', icon: Shield },
  20: { label: 'WORLD SUMMIT', sub: 'Safe zone', color: '#38bdf8', icon: Building2 },
  30: { label: 'DEPORTED', sub: 'Go to Detained', color: '#f43f5e', icon: Plane },
};

export interface TileProps {
  view: GameView;
  index: number;
  highlight: 'none' | 'pickable' | 'dim';
  onClick: () => void;
}

export function Tile({ view, index, highlight, onClick }: TileProps) {
  const def = tileDef(index);
  const { row, col, side } = gridPos(index);
  const ts = view.tiles[index];
  const owner = playerById(view, ts?.owner);
  const lease = ts?.leaseId ? view.leases.find((l) => l.id === ts.leaseId) : undefined;
  const tenant = playerById(view, lease?.tenantId);
  const fx = tileEffects(view, index);
  const regionColor = def.region ? REGIONS[def.region].color : undefined;
  const horizontal = side === 'left' || side === 'right';

  const base = `group/tile relative overflow-hidden text-left transition-all duration-150 [container-type:size] ${
    highlight === 'pickable' ? 'z-10 ring-2 ring-gold cursor-pointer animate-pulse-ring' : highlight === 'dim' ? 'opacity-35' : 'cursor-pointer hover:z-10 hover:brightness-125'
  }`;
  const style = { gridRow: row, gridColumn: col, background: owner ? `linear-gradient(0deg, ${owner.color}22, ${owner.color}22), #121a2f` : '#111a2e' };

  if (side === 'corner') {
    const c = CORNER_STYLE[index] ?? CORNER_STYLE[0]!;
    const Icon = c.icon;
    return (
      <button type="button" onClick={onClick} className={`${base} flex flex-col items-center justify-center gap-0.5 rounded-md border border-line p-1`} style={{ ...style, background: `radial-gradient(circle at 50% 40%, ${c.color}30, #111a2e 70%)` }} aria-label={def.name}>
        <Icon className="h-[28cqh] w-[28cqh]" style={{ color: c.color }} />
        <span className="text-center font-display text-[max(8px,10cqh)] font-bold leading-none tracking-wide" style={{ color: c.color }}>
          {c.label}
        </span>
        <span className="hidden text-center text-[max(7px,7.5cqh)] leading-none text-muted @[90px]:block">{c.sub}</span>
      </button>
    );
  }

  const buildings = ts && ts.level > 0 ? (ts.level === 5 ? 'hotel' : ts.level) : 0;

  return (
    <button
      type="button"
      onClick={onClick}
      className={`${base} rounded-[5px] border ${owner ? 'border-white/10' : 'border-line'}`}
      style={{ ...style, boxShadow: owner ? `inset 0 0 0 1.5px ${owner.color}aa` : undefined }}
      aria-label={`${def.name}${owner ? `, owned by ${owner.name}` : ''}`}
    >
      {regionColor && <span className={`absolute ${BAND_POS[side]}`} style={{ background: regionColor }} />}
      <div
        className={`absolute flex items-center justify-center gap-[3cqmin] ${horizontal ? 'inset-y-0 flex-row px-[6cqmin]' : 'inset-x-0 flex-col py-[5cqmin]'} ${
          side === 'bottom' ? 'bottom-0 top-[16%]' : side === 'top' ? 'top-0 bottom-[16%]' : side === 'left' ? 'left-0 right-[16%]' : 'right-0 left-[16%]'
        }`}
      >
        {def.type === 'country' && def.code ? (
          <img src={FLAGS[def.code]} alt="" draggable={false} className={`${horizontal ? 'h-[46cqh]' : 'w-[62cqw]'} aspect-[4/3] rounded-[2px] object-cover shadow`} />
        ) : (
          <span style={{ color: SPECIAL_COLOR[def.type] ?? '#cbd5e1' }}>
            <SpecialIcon type={def.type} size={16} />
          </span>
        )}
        <div className={`flex min-w-0 flex-col ${horizontal ? 'items-start' : 'items-center'}`}>
          <span className={`hidden max-w-full truncate font-semibold leading-tight text-ink/90 ${horizontal ? '@[70px]:block text-[max(8px,17cqh)]' : '@[44px]:block text-[max(7.5px,13cqw)]'}`}>{def.name}</span>
          {def.price !== undefined && !owner && (
            <span className={`hidden tabular font-medium leading-tight text-muted ${horizontal ? '@[70px]:block text-[max(7.5px,15cqh)]' : '@[44px]:block text-[max(7px,12cqw)]'}`}>{money(def.price)}</span>
          )}
          {def.type === 'tax' && (
            <span className={`hidden tabular leading-tight text-[#fb7185] ${horizontal ? '@[70px]:block text-[max(7.5px,15cqh)]' : '@[44px]:block text-[max(7px,12cqw)]'}`}>{money(def.taxAmount ?? 0)}</span>
          )}
        </div>
      </div>

      {/* Buildings */}
      {buildings !== 0 && (
        <span className={`absolute flex gap-[2px] ${side === 'bottom' ? 'left-1/2 top-[2%] -translate-x-1/2' : side === 'top' ? 'bottom-[2%] left-1/2 -translate-x-1/2' : side === 'left' ? 'right-[2%] top-1/2 -translate-y-1/2 flex-col' : 'left-[2%] top-1/2 -translate-y-1/2 flex-col'}`}>
          {buildings === 'hotel' ? (
            <span className="h-[9px] w-[16px] rounded-[2px] bg-[#ef4444] shadow ring-1 ring-black/40" title="Hotel" />
          ) : (
            Array.from({ length: buildings }, (_, i) => <span key={i} className="h-[7px] w-[7px] rounded-[2px] bg-[#22c55e] shadow ring-1 ring-black/40" />)
          )}
        </span>
      )}

      {/* Owner marker */}
      {owner && <span className="absolute bottom-[3px] right-[3px] h-[8px] w-[8px] rounded-full ring-1 ring-black/50" style={{ background: owner.color }} />}

      {/* Mortgaged */}
      {ts?.mortgaged && (
        <span className="absolute inset-0 grid place-items-center bg-[repeating-linear-gradient(135deg,rgba(0,0,0,0.55)_0_5px,rgba(0,0,0,0.25)_5px_10px)]">
          <span className="rounded bg-black/70 px-1 text-[9px] font-bold tracking-wider text-[#fca5a5]">MORTGAGED</span>
        </span>
      )}

      {/* Lease */}
      {lease && tenant && (
        <span className="absolute left-[3px] top-[3px] grid h-[14px] w-[14px] place-items-center rounded-full ring-1 ring-black/40" style={{ background: tenant.color }} title={`Leased to ${tenant.name}`}>
          <Key size={9} className="text-white" />
        </span>
      )}

      {/* Effects */}
      {(fx.boosted || fx.reduced) && <span className={`pointer-events-none absolute inset-0 rounded-[5px] ${fx.boosted ? 'shadow-[inset_0_0_10px_rgba(251,191,36,0.75)]' : 'shadow-[inset_0_0_10px_rgba(96,165,250,0.75)]'}`} />}
      {fx.haunted && (
        <span className="absolute right-[3px] top-[3px] text-ghost drop-shadow" title="Haunted">
          <Ghost size={12} />
        </span>
      )}
    </button>
  );
}
