import { Bot } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { BOARD, type GameView } from '@brokedown/shared';
import { gridPos } from './layout';
import { Tile } from './Tile';
import { ui, useUi } from './uiStore';
import { useAnimatedPositions } from './useAnimatedPositions';

export function Board({ view, children }: { view: GameView; children: ReactNode }) {
  const picker = useUi((s) => s.picker);
  const active = view.players.filter((p) => p.status === 'active');
  const targets = useMemo(() => Object.fromEntries(active.map((p) => [p.id, p.position])), [active.map((p) => `${p.id}:${p.position}`).join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useAnimatedPositions(targets);

  const byTile = new Map<number, typeof active>();
  for (const p of active) {
    const pos = shown[p.id] ?? p.position;
    byTile.set(pos, [...(byTile.get(pos) ?? []), p]);
  }

  return (
    <div className="relative aspect-square w-full select-none">
      <div className="grid h-full w-full gap-[2px] rounded-2xl border border-line-strong bg-[#0a1122] p-[3px] shadow-2xl" style={{ gridTemplateColumns: '1.55fr repeat(9, 1fr) 1.55fr', gridTemplateRows: '1.55fr repeat(9, 1fr) 1.55fr' }}>
        {BOARD.map((t) => (
          <Tile
            key={t.index}
            view={view}
            index={t.index}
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

        {/* Tokens */}
        {[...byTile.entries()].map(([tile, players]) => {
          const { row, col } = gridPos(tile);
          return (
            <div key={`tok-${tile}`} className="pointer-events-none z-20 flex flex-wrap content-center items-center justify-center gap-[2px] p-[8%]" style={{ gridRow: row, gridColumn: col }}>
              {players.map((p) => {
                const current = view.turn.playerId === p.id;
                return (
                  <span
                    key={p.id}
                    className={`grid aspect-square w-[clamp(12px,38%,26px)] place-items-center rounded-full border-2 border-white/90 text-[clamp(7px,1.1vw,11px)] font-bold text-white shadow-[0_3px_8px_rgba(0,0,0,0.6)] transition-transform duration-150 ${current ? 'scale-110 ring-2 ring-gold' : ''}`}
                    style={{ background: p.color }}
                    title={p.name}
                  >
                    {p.isBot ? <Bot size={10} /> : p.name.slice(0, 1).toUpperCase()}
                  </span>
                );
              })}
            </div>
          );
        })}

        {/* Center */}
        <div className="relative overflow-hidden rounded-xl" style={{ gridRow: '2 / 11', gridColumn: '2 / 11' }}>
          {children}
        </div>
      </div>
      {picker && (
        <div className="absolute inset-x-0 -top-3 z-30 flex justify-center">
          <div className="flex items-center gap-3 rounded-full border border-gold/50 bg-[#1f1705] px-4 py-1.5 text-sm font-semibold text-gold shadow-xl">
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
