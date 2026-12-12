import { ArrowLeftRight, Bot, Crown, Ghost, Layers, Lock, WifiOff } from 'lucide-react';
import { netWorth, propertiesOf, type GameView } from '@brokedown/shared';
import { money } from '../lib/format';
import { asState } from './helpers';
import { ui } from './uiStore';

export function PlayerList({ view, hostId }: { view: GameView; hostId: string }) {
  const state = asState(view);
  const order = view.order.map((id) => view.players.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p);
  const me = view.players.find((p) => p.id === view.you);
  return (
    <div className="space-y-1.5">
      {order.map((p) => {
        const current = view.turn.playerId === p.id && view.phase === 'playing';
        const out = p.status !== 'active';
        const debt = view.debts.filter((d) => d.debtorId === p.id).reduce((s, d) => s + d.amount, 0);
        const props = propertiesOf(state, p.id).length;
        const canTrade = me?.status === 'active' && !out && p.id !== view.you && view.phase === 'playing';
        return (
          <div
            key={p.id}
            className={`relative overflow-hidden rounded-xl border px-3 py-2 transition ${current ? 'border-gold/60 bg-panel-2 shadow-[0_0_0_1px_rgba(251,191,36,0.25)]' : 'border-line bg-panel/60'} ${out ? 'opacity-55' : ''}`}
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
                  {!p.connected && !p.isBot && p.status === 'active' && <WifiOff size={12} className="shrink-0 text-danger" />}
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
              <div className="text-right">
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
            {canTrade && (
              <button onClick={() => ui.openTrade(p.id)} className="absolute bottom-1.5 right-24 hidden rounded-md p-1 text-faint transition hover:bg-white/5 hover:text-ink sm:block" title={`Trade with ${p.name}`} aria-label={`Trade with ${p.name}`}>
                <ArrowLeftRight size={13} />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
