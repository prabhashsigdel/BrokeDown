import { Landmark, Plane, Zap } from 'lucide-react';
import { REGIONS, REGION_IDS, AIRPORT_TILES, ENERGY_TILES, calcRent, tileDef, type GameView } from '@brokedown/shared';
import { FLAGS } from '../lib/flags';
import { money } from '../lib/format';
import { asState } from './helpers';
import { ui } from './uiStore';

interface Group {
  key: string;
  label: string;
  color: string;
  tiles: number[];
}

/** Every buyable group in board order: regions first (by their first tile), then airports and energy. */
function allGroups(): Group[] {
  const regions = REGION_IDS.map((id) => ({ key: id, label: REGIONS[id].name, color: REGIONS[id].color, tiles: REGIONS[id].tiles }));
  regions.sort((a, b) => (a.tiles[0] ?? 0) - (b.tiles[0] ?? 0));
  return [...regions, { key: 'airports', label: 'Airports', color: '#cbd5e1', tiles: AIRPORT_TILES }, { key: 'energy', label: 'Energy', color: '#fbbf24', tiles: ENERGY_TILES }];
}
const GROUPS = allGroups();

/** Your properties, grouped by region, with how close you are to each full set. */
export function MyProperties({ view }: { view: GameView }) {
  const me = view.players.find((p) => p.id === view.you);
  if (!me || me.status !== 'active') return null;
  const state = asState(view);
  const owned = GROUPS.map((g) => ({ ...g, mine: g.tiles.filter((t) => view.tiles[t]?.owner === me.id) })).filter((g) => g.mine.length > 0);

  return (
    <section className="flex min-h-0 flex-col rounded-2xl border border-line bg-panel/70 p-3" aria-label="Your properties">
      <h2 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
        <Landmark size={13} /> Your properties
      </h2>
      {owned.length === 0 ? (
        <p className="text-sm leading-snug text-faint">Nothing yet. Land on a country nobody owns to buy it.</p>
      ) : (
        <div className="-mr-1 min-h-0 space-y-2.5 overflow-y-auto pr-1">
          {owned.map((g) => {
            const full = g.mine.length === g.tiles.length;
            return (
              <div key={g.key}>
                <div className="mb-1 flex items-center gap-2 text-xs">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: g.color }} />
                  <span className="font-semibold text-ink/90">{g.label}</span>
                  <span className={`ml-auto rounded-full px-1.5 py-px font-semibold tabular ${full ? 'bg-money/15 text-money' : 'text-faint'}`}>
                    {full ? 'Full set' : `${g.mine.length}/${g.tiles.length}`}
                  </span>
                </div>
                <ul className="space-y-1">
                  {g.mine.map((t) => {
                    const def = tileDef(t);
                    const ts = view.tiles[t];
                    const rent = ts?.mortgaged ? null : def.type === 'energy' ? `${calcRent(state, t, 1)}× dice` : money(calcRent(state, t, 7));
                    return (
                      <li key={t}>
                        <button
                          type="button"
                          onClick={() => ui.selectTile(t)}
                          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition-colors duration-150 hover:bg-white/5 active:scale-[0.99]"
                        >
                          {def.code ? (
                            <img src={FLAGS[def.code]} alt="" className="h-3.5 w-[19px] shrink-0 rounded-[2px] object-cover ring-1 ring-black/30" />
                          ) : def.type === 'airport' ? (
                            <Plane size={14} className="shrink-0 text-[#cbd5e1]" />
                          ) : (
                            <Zap size={14} className="shrink-0 text-[#fbbf24]" />
                          )}
                          <span className="min-w-0 flex-1 truncate font-medium">{def.name}</span>
                          {ts && ts.level > 0 && (
                            <span className={`rounded px-1 text-[10px] font-bold ${ts.level === 5 ? 'bg-[#ef4444]/20 text-[#fca5a5]' : 'bg-money/15 text-money'}`}>{ts.level === 5 ? 'Hotel' : `${ts.level}H`}</span>
                          )}
                          {rent === null ? <span className="text-[11px] font-semibold text-[#fca5a5]">Mortgaged</span> : <span className="text-xs font-semibold text-muted tabular">{rent}</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
