import { Bot } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BOARD, type GameView, type ViewPlayer } from '@brokedown/shared';
import { textOn } from '../lib/format';
import { BOARD_GAP_PX, BOARD_PAD_PX, GRID_TEMPLATE, gridPos, tokenAnchor, type Side } from './layout';
import { Tile } from './Tile';
import { ui, useUi } from './uiStore';
import { useAnimatedPositions } from './useAnimatedPositions';

/** Time for a token to move one tile. Slow enough to follow, quick enough not to drag. */
const STEP_MS = 250;
/** How long the landing ring stays on a tile. */
const LANDED_MS = 1000;
/** Pause after a token lands before popups open, so you see where it landed first. */
const SETTLE_MS = 300;

export function Board({ view, children }: { view: GameView; children: ReactNode }) {
  const picker = useUi((s) => s.picker);
  const active = view.players.filter((p) => p.status === 'active');
  const targets = useMemo(() => Object.fromEntries(active.map((p) => [p.id, p.position])), [active.map((p) => `${p.id}:${p.position}`).join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useAnimatedPositions(targets, STEP_MS);
  const landed = useLandings(active, shown, targets);
  useReportMoving(shown, targets);

  return (
    <div className="relative aspect-square w-full select-none">
      <div
        className="grid h-full w-full rounded-2xl border border-white/[0.07] bg-black shadow-[0_24px_60px_rgba(0,0,0,0.55)]"
        style={{ gridTemplateColumns: GRID_TEMPLATE, gridTemplateRows: GRID_TEMPLATE, gap: BOARD_GAP_PX, padding: BOARD_PAD_PX }}
      >
        {BOARD.map((t) => (
          <Tile
            key={t.index}
            view={view}
            index={t.index}
            landedColor={landed[t.index]}
            highlight={picker ? (picker.allowed(t.index) ? 'pickable' : 'dim') : 'none'}
            onClick={() => {
              if (picker) {
                if (picker.allowed(t.index)) {
                  picker.onPick(t.index);
                  ui.pick(null);
                }
                return;
              }
              ui.selectTile(t.index);
            }}
          />
        ))}

        <div className="relative overflow-hidden rounded-xl [container-type:size]" style={{ gridRow: '2 / 11', gridColumn: '2 / 11' }}>
          {children}
        </div>
      </div>

      <TokenLayer view={view} players={active} shown={shown} />

      {picker && (
        <div className="absolute inset-x-0 -top-3 z-30 flex justify-center">
          <div className="flex items-center gap-3 rounded-full border border-gold/50 bg-panel-2 px-4 py-1.5 text-sm font-semibold text-gold shadow-xl">
            {picker.title}
            <button onClick={() => ui.pick(null)} className="rounded-full bg-white/10 px-2 py-0.5 text-xs text-ink hover:bg-white/20">
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Tell the rest of the UI whether tokens are still moving, so popups can wait for them. */
function useReportMoving(shown: Record<string, number>, targets: Record<string, number>): void {
  const moving = Object.entries(targets).some(([id, t]) => shown[id] !== undefined && shown[id] !== t);
  useEffect(() => {
    if (moving) {
      ui.setTokensMoving(true);
      return;
    }
    const timer = window.setTimeout(() => ui.setTokensMoving(false), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [moving]);
  useEffect(() => () => ui.setTokensMoving(false), []);
}

/** Tiles where a token has just finished moving, with that player's colour, for a short ring. */
function useLandings(players: ViewPlayer[], shown: Record<string, number>, targets: Record<string, number>): Record<number, string> {
  const [landed, setLanded] = useState<Record<number, string>>({});
  const prev = useRef(shown);
  useEffect(() => {
    const arrivals: Record<number, string> = {};
    for (const p of players) {
      const now = shown[p.id];
      const before = prev.current[p.id];
      if (now === undefined || now !== targets[p.id] || before === undefined || before === now) continue;
      arrivals[now] = p.color;
    }
    prev.current = shown;
    if (Object.keys(arrivals).length === 0) return;
    setLanded((l) => ({ ...l, ...arrivals }));
    const timer = window.setTimeout(() => {
      setLanded((l) => Object.fromEntries(Object.entries(l).filter(([tile]) => !(tile in arrivals))));
    }, LANDED_MS);
    return () => window.clearTimeout(timer);
  }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps
  return landed;
}

/** Spread tokens that share a tile along the tile's inner edge (or in a square on corners). */
function clusterOffset(side: Side, i: number, n: number): [number, number] {
  if (n <= 1) return [0, 0];
  if (side === 'corner') {
    const spots: [number, number][] = [[-11, -11], [11, -11], [-11, 11], [11, 11], [0, -20], [0, 20]];
    return spots[i] ?? [0, 0];
  }
  const step = Math.min(15, 34 / (n - 1));
  const along = (i - (n - 1) / 2) * step;
  return side === 'top' || side === 'bottom' ? [along, 0] : [0, along];
}

/** Which way the "YOU" tag sits from the token: always toward the middle of the board. */
const TAG_POS: Record<Side, string> = {
  top: 'left-1/2 top-full mt-1 -translate-x-1/2',
  bottom: 'left-1/2 bottom-full mb-1 -translate-x-1/2',
  left: 'left-full top-1/2 ml-1 -translate-y-1/2',
  right: 'right-full top-1/2 mr-1 -translate-y-1/2',
  corner: '',
};

/** On corners the tag goes diagonally into the board, so it doesn't cover the next tile. */
const CORNER_TAG_POS: Record<number, string> = {
  0: 'left-[80%] top-[80%]',
  10: 'right-[80%] top-[80%]',
  20: 'right-[80%] bottom-[80%]',
  30: 'left-[80%] bottom-[80%]',
};

function TokenLayer({ view, players, shown }: { view: GameView; players: ViewPlayer[]; shown: Record<string, number> }) {
  // Draw your own token last so it is always on top.
  const ordered = [...players].sort((a, b) => Number(a.id === view.you) - Number(b.id === view.you));
  const byTile = new Map<number, string[]>();
  for (const p of ordered) {
    const tile = shown[p.id] ?? p.position;
    byTile.set(tile, [...(byTile.get(tile) ?? []), p.id]);
  }

  return (
    <div className="pointer-events-none absolute inset-0 z-20 [container-type:size]" aria-hidden>
      {ordered.map((p) => {
        const tile = shown[p.id] ?? p.position;
        const mates = byTile.get(tile) ?? [p.id];
        const { side } = gridPos(tile);
        const [ox, oy] = clusterOffset(side, mates.indexOf(p.id), mates.length);
        const { x, y } = tokenAnchor(tile);
        return <Token key={p.id} player={p} tile={tile} side={side} me={p.id === view.you} current={view.turn.playerId === p.id} x={`calc(${x} + ${ox}px)`} y={`calc(${y} + ${oy}px)`} />;
      })}
    </div>
  );
}

function Token({ player, tile, side, me, current, x, y }: { player: ViewPlayer; tile: number; side: Side; me: boolean; current: boolean; x: string; y: string }) {
  const size = me ? 'clamp(18px, 4.8cqw, 40px)' : 'clamp(15px, 3.9cqw, 32px)';
  const ring = current ? '0 0 0 3px #a3e635, 0 6px 14px rgba(0,0,0,0.6)' : '0 5px 12px rgba(0,0,0,0.6)';
  return (
    <div
      className="motion-move absolute left-0 top-0 transition-transform duration-[250ms] ease-[var(--ease-in-out-strong)]"
      style={{ transform: `translate(calc(${x} - 50%), calc(${y} - 50%))`, width: size, height: size, zIndex: me ? 3 : current ? 2 : 1 }}
      title={me ? `You (${player.name})` : player.name}
    >
      <div key={tile} className="token-hop relative h-full w-full animate-[token-hop_250ms_var(--ease-out-strong)]">
        <span
          className={`grid h-full w-full place-items-center rounded-full font-tile font-extrabold leading-none ${me ? 'border-[3px] border-white' : 'border-[2.5px] border-white/90'}`}
          style={{ background: player.color, color: textOn(player.color), boxShadow: ring, fontSize: me ? 'clamp(9px, 2.2cqw, 17px)' : 'clamp(8px, 1.8cqw, 14px)' }}
        >
          {player.isBot ? <Bot className="h-[55%] w-[55%]" strokeWidth={2.4} /> : player.name.slice(0, 1).toUpperCase()}
        </span>
        {me && current && <span className="absolute inset-0 rounded-full animate-[you-pulse_1.6s_ease-out_infinite]" />}
        {me && <span className={`absolute rounded-full bg-white px-1.5 py-px font-tile text-[clamp(8px,1.4cqw,11px)] font-extrabold uppercase leading-tight tracking-wide text-black shadow ${side === 'corner' ? (CORNER_TAG_POS[tile] ?? '') : TAG_POS[side]}`}>You</span>}
      </div>
    </div>
  );
}
