import { Building2, Coins, Ghost, Key, Landmark, Lock, Newspaper, Plane, PlaneTakeoff, Play, Plug, ShoppingBag, TrendingUp, Zap, type LucideIcon } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { REGIONS, START_SALARY, activeEffects, calcRent, tileDef, type Effect, type GameView, type TileDef } from '@brokedown/shared';
import { FLAGS } from '../lib/flags';
import { money, textOn } from '../lib/format';
import { asState, playerById } from './helpers';
import { gridPos, type Side } from './layout';

// ---------------------------------------------------------------------------
// Tile anatomy
//
// Every edge tile is drawn as one "face" laid out with its outer edge at the top:
//   price or owner pill  ·  name  ·  flag or icon  ·  region strip (inner edge)
// The face is then turned to match its side of the board: upright on the top row,
// mirrored top-to-bottom on the bottom row, and turned 90° on the side columns so
// long names run along the tile instead of being cut off.
// ---------------------------------------------------------------------------

const SPECIAL: Record<string, { icon: LucideIcon; color: string }> = {
  airport: { icon: Plane, color: '#cbd5e1' },
  energy: { icon: Zap, color: '#fbbf24' },
  tax: { icon: Landmark, color: '#fb7185' },
  news: { icon: Newspaper, color: '#60a5fa' },
  blackMarket: { icon: ShoppingBag, color: '#c084fc' },
  casino: { icon: Coins, color: '#f472b6' },
  stock: { icon: TrendingUp, color: '#34d399' },
};

const CORNERS: Record<number, { label: string; sub: string; color: string; icon: LucideIcon }> = {
  0: { label: 'Start', sub: `Collect ${money(START_SALARY)}`, color: '#a3e635', icon: Play },
  10: { label: 'Detained', sub: 'Just visiting', color: '#f97316', icon: Lock },
  20: { label: 'World Summit', sub: 'Safe zone', color: '#38bdf8', icon: Building2 },
  30: { label: 'Deported', sub: 'Go to Detained', color: '#f43f5e', icon: PlaneTakeoff },
};

/** How the upright face is turned for each side of the board. */
const FACE_TRANSFORM: Record<Exclude<Side, 'corner'>, string> = {
  top: 'translate(-50%, -50%)',
  bottom: 'translate(-50%, -50%)',
  left: 'translate(-50%, -50%) rotate(-90deg)',
  right: 'translate(-50%, -50%) rotate(90deg)',
};

/** Direction of the region tint: strongest at the tile's inner edge. */
const TINT_ANGLE: Record<Exclude<Side, 'corner'>, string> = { top: '0deg', bottom: '180deg', left: '270deg', right: '90deg' };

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

/** The pill on the tile's outer edge: the price when unowned, the rent the owner collects when owned. */
function pillText(view: GameView, def: TileDef, owned: boolean, mortgaged: boolean): string | null {
  if (def.type === 'tax') return money(def.taxAmount ?? 0);
  if (def.price === undefined) return null;
  if (!owned) return money(def.price);
  if (mortgaged) return 'Mortgaged';
  if (def.type === 'energy') return `${calcRent(asState(view), def.index, 1)}× dice`;
  return money(calcRent(asState(view), def.index, 7));
}

export interface TileProps {
  view: GameView;
  index: number;
  highlight: 'none' | 'pickable' | 'dim';
  /** Colour of the player whose token just landed here, for a short ring. */
  landedColor?: string;
  onClick: () => void;
}

export function Tile({ view, index, highlight, landedColor, onClick }: TileProps) {
  const def = tileDef(index);
  const { row, col, side } = gridPos(index);
  const ts = view.tiles[index];
  const owner = playerById(view, ts?.owner);
  const lease = ts?.leaseId ? view.leases.find((l) => l.id === ts.leaseId) : undefined;
  const tenant = playerById(view, lease?.tenantId);
  const fx = tileEffects(view, index);
  const regionColor = def.region ? REGIONS[def.region].color : undefined;

  const interactive =
    highlight === 'pickable' ? 'z-10 cursor-pointer ring-2 ring-gold animate-pulse-ring' : highlight === 'dim' ? 'opacity-35' : 'cursor-pointer hover:z-10 hover:brightness-125';
  const base = `group/tile relative overflow-hidden rounded-[7px] text-left transition-[filter,opacity] duration-150 ease-out [container-type:size] focus-visible:z-10 ${interactive}`;
  const gridStyle: CSSProperties = { gridRow: row, gridColumn: col };

  const landed = landedColor && (
    <span
      aria-hidden
      className="pointer-events-none absolute inset-0 z-20 rounded-[7px] animate-[land-ring_900ms_var(--ease-out-strong)_forwards]"
      style={{ boxShadow: `inset 0 0 0 2px ${landedColor}, inset 0 0 16px ${landedColor}` }}
    />
  );

  if (side === 'corner') {
    const c = CORNERS[index] ?? CORNERS[0]!;
    const Icon = c.icon;
    return (
      <button
        type="button"
        onClick={onClick}
        className={`${base} flex flex-col items-center justify-center border border-white/35`}
        style={{ ...gridStyle, background: `radial-gradient(120% 90% at 50% 38%, ${c.color}2e, #0e0e0e 72%)` }}
        aria-label={`${def.name}. ${c.sub}`}
      >
        <span className="grid h-[36cqh] w-[36cqh] shrink-0 place-items-center rounded-[22%] shadow-[0_6px_14px_rgba(0,0,0,0.45)]" style={{ background: `linear-gradient(160deg, ${c.color}, ${c.color}99)` }}>
          <Icon className="h-[58%] w-[58%] text-white drop-shadow" strokeWidth={2.4} />
        </span>
        <span className="mt-[6cqh] font-tile text-[max(9px,13.5cqh)] font-extrabold uppercase leading-none tracking-[0.02em]" style={{ color: c.color }}>
          {c.label}
        </span>
        <span className="mt-[3cqh] hidden font-tile text-[max(8px,9.5cqh)] font-medium leading-none text-ink/70 @[84px]:block">{c.sub}</span>
        {landed}
      </button>
    );
  }

  const pill = pillText(view, def, !!owner, !!ts?.mortgaged);
  const buildings = ts && ts.level > 0 ? ts.level : 0;
  const tint = regionColor ?? SPECIAL[def.type]?.color;
  const background = `linear-gradient(${TINT_ANGLE[side]}, ${tint ? `${tint}26` : 'transparent'}, transparent 70%), #0e0e0e`;

  return (
    <button
      type="button"
      onClick={onClick}
      className={`${base} border border-white/35 ${ts?.mortgaged ? 'saturate-[0.2]' : ''}`}
      style={{ ...gridStyle, background, boxShadow: owner ? `inset 0 0 0 2px ${owner.color}` : undefined }}
      aria-label={`${def.name}${pill ? `, ${owner ? `rent ${pill}` : pill}` : ''}${owner ? `, owned by ${owner.name}` : ''}${ts?.mortgaged ? ', mortgaged' : ''}`}
    >
      <TileFace side={side}>
        {pill ? (
          <span
            className="max-w-[92%] truncate rounded-full @max-[44px]:hidden px-[7cqw] py-[1.5cqh] font-tile text-[max(9px,15cqw)] font-bold leading-none tabular shadow-[0_1px_3px_rgba(0,0,0,0.4)]"
            style={owner ? { background: owner.color, color: textOn(owner.color) } : { background: 'rgb(255 255 255 / 0.1)', color: def.type === 'tax' ? '#fda4af' : '#e8ecf4' }}
          >
            {pill}
          </span>
        ) : (
          <span />
        )}
        {/* Too small to read on phones: only the flag or icon and the strip stay; tap for details. */}
        <span className="line-clamp-2 w-full @max-[44px]:hidden px-[4cqw] text-center font-tile text-[max(10px,20cqw)] font-bold leading-[1.02] text-ink [overflow-wrap:anywhere]">{def.name}</span>
        <TileArt def={def} />
        {/* Inner-edge strip: the region colour, or the owner's colour once someone owns it.
            The faint tile tint keeps showing the region either way. */}
        <span className={`flex w-full items-center justify-center gap-[3cqw] ${owner ? 'h-[10cqh]' : 'h-[7cqh]'}`} style={{ background: owner?.color ?? regionColor ?? 'transparent' }}>
          {buildings === 5 && <span className="h-[150%] w-[34cqw] rounded-[2px] bg-[#ef4444] ring-1 ring-black/50" title="Hotel" />}
          {buildings > 0 && buildings < 5 && Array.from({ length: buildings }, (_, i) => <span key={i} className="aspect-square h-[150%] rounded-[2px] bg-[#22c55e] ring-1 ring-black/50" />)}
        </span>
      </TileFace>

      {lease && tenant && (
        <span className="absolute left-[3px] top-[3px] z-10 grid h-[14px] w-[14px] place-items-center rounded-full ring-1 ring-black/40" style={{ background: tenant.color }} title={`Leased to ${tenant.name}`}>
          <Key size={9} className="text-white" />
        </span>
      )}
      {(fx.boosted || fx.reduced) && <span className={`pointer-events-none absolute inset-0 rounded-[7px] ${fx.boosted ? 'shadow-[inset_0_0_12px_rgba(251,191,36,0.8)]' : 'shadow-[inset_0_0_12px_rgba(96,165,250,0.8)]'}`} />}
      {fx.haunted && (
        <span className="absolute right-[3px] top-[3px] z-10 text-ghost drop-shadow" title="Haunted">
          <Ghost size={12} />
        </span>
      )}
      {landed}
    </button>
  );
}

/**
 * The upright tile face, sized as the tile would be on the top row and turned into
 * place. On the side columns its width is the tile's height, so names get the long side.
 * On the bottom row the order is mirrored so the pill still sits on the outer edge.
 */
function TileFace({ side, children }: { side: Exclude<Side, 'corner'>; children: ReactNode }) {
  const turned = side === 'left' || side === 'right';
  return (
    <div
      className={`absolute left-1/2 top-1/2 flex items-center justify-between [container-type:size] ${side === 'bottom' ? 'flex-col-reverse pb-[5cqh]' : 'flex-col pt-[5cqh]'}`}
      style={{ width: turned ? '100cqh' : '100cqw', height: turned ? '100cqw' : '100cqh', transform: FACE_TRANSFORM[side] }}
    >
      {children}
    </div>
  );
}

function TileArt({ def }: { def: TileDef }) {
  if (def.type === 'country' && def.code) {
    return <img src={FLAGS[def.code]} alt="" draggable={false} className="aspect-[4/3] w-[54cqw] max-w-[60cqh] shrink-0 rounded-[3px] object-cover shadow-[0_2px_6px_rgba(0,0,0,0.5)] ring-1 ring-black/30" />;
  }
  const special = SPECIAL[def.type];
  const Icon = special?.icon ?? Plug;
  const color = special?.color ?? '#cbd5e1';
  return (
    <span className="grid aspect-square w-[46cqw] max-w-[44cqh] shrink-0 place-items-center rounded-[26%]" style={{ background: `linear-gradient(160deg, ${color}40, ${color}14)`, boxShadow: `inset 0 0 0 1px ${color}55, 0 3px 8px rgba(0,0,0,0.45)` }}>
      <Icon className="h-[60%] w-[60%]" style={{ color }} strokeWidth={2.2} />
    </span>
  );
}
