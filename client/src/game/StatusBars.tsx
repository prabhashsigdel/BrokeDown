import { AlertTriangle, Ghost, Skull, Wand2 } from 'lucide-react';
import { useState } from 'react';
import { isOwnable, liquidationValue, rentCollector, type GameView } from '@brokedown/shared';
import { money } from '../lib/format';
import { api } from '../net/store';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { asState, playerById } from './helpers';
import { ui, useUi } from './uiStore';

export function DebtBar({ view }: { view: GameView }) {
  const me = playerById(view, view.you);
  const confirm = useUi((s) => s.bankruptcyConfirm);
  const debts = view.debts.filter((d) => d.debtorId === view.you);
  if (!me || debts.length === 0) return null;
  const owed = debts.reduce((s, d) => s + d.amount, 0);
  const canRaise = liquidationValue(asState(view), me.id);
  const first = debts[0];
  const creditor = first && first.creditor !== 'bank' ? playerById(view, first.creditor)?.name : 'the bank';
  return (
    <div className="animate-pop rounded-2xl border border-danger/50 bg-[#2a0d17] p-3 shadow-[0_0_30px_-10px_rgba(244,63,94,0.6)]">
      <div className="flex items-start gap-2.5">
        <AlertTriangle size={20} className="mt-0.5 shrink-0 text-danger" />
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-[#ffd6de]">
            You owe {money(owed)} to {creditor} and have {money(me.cash)}.
          </div>
          <div className="mt-0.5 text-xs leading-relaxed text-[#fda4af]/90">
            Raise {money(owed - me.cash)} more: click your properties on the board to demolish, mortgage, sell or auction them, or trade and lease. It's paid automatically once you have enough. Selling everything to the bank would raise about {money(canRaise)}.
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {me.shares > 0 && (
              <Button size="sm" onClick={() => void api.act({ type: 'stockSell', shares: me.shares })}>
                Sell {me.shares} shares ({money(me.shares * view.stock.price)})
              </Button>
            )}
            <Button size="sm" variant="danger" icon={<Skull size={14} />} onClick={() => ui.confirmBankruptcy(true)}>
              Declare bankruptcy
            </Button>
          </div>
        </div>
      </div>
      {confirm && (
        <Modal
          title="Declare bankruptcy?"
          width="sm"
          onClose={() => ui.confirmBankruptcy(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => ui.confirmBankruptcy(false)}>Keep trying</Button>
              <Button variant="danger" onClick={() => { ui.confirmBankruptcy(false); void api.act({ type: 'declareBankruptcy' }); }}>Go bankrupt</Button>
            </>
          }
        >
          <p className="text-sm leading-relaxed">
            Everything you own goes to the bank{creditor !== 'the bank' ? `, and the bank pays ${creditor} what you owe them` : ''}. Your buildings and shares are sold first. You'll come back as a <span className="font-semibold text-ghost">ghost</span> and can still haunt, nudge and curse players.
          </p>
        </Modal>
      )}
    </div>
  );
}

export function GhostBar({ view }: { view: GameView }) {
  const me = playerById(view, view.you);
  const [mode, setMode] = useState<'nudge' | 'curse' | null>(null);
  if (!me || me.status !== 'ghost' || !me.ghost || view.phase !== 'playing') return null;
  const ready = view.round >= me.ghost.readyRound;
  const targets = view.players.filter((p) => p.status === 'active' && p.id !== me.ghost?.lastTargetId);
  const state = asState(view);

  return (
    <div className="rounded-2xl border border-ghost/40 bg-[#1a1233] p-3">
      <div className="flex items-center gap-2 font-semibold text-ghost">
        <Ghost size={18} /> You're a ghost
        <span className="ml-auto text-xs font-normal text-muted">{ready ? 'Power ready' : `Recharges in round ${me.ghost.readyRound}`}</span>
      </div>
      <p className="mt-1 text-xs text-muted">One action every 2 rounds. You can't target the same player twice in a row.</p>
      <div className="mt-2 grid grid-cols-3 gap-2">
        <Button
          size="sm"
          disabled={!ready}
          icon={<Ghost size={13} />}
          onClick={() =>
            ui.pick({
              title: 'Pick a property to haunt',
              allowed: (t) => {
                if (!isOwnable(t)) return false;
                const c = rentCollector(state, t);
                return !!c && c !== me.ghost?.lastTargetId && view.players.some((p) => p.id === c && p.status === 'active');
              },
              onPick: (tile) => void api.act({ type: 'ghostHaunt', tile }),
            })
          }
        >
          Haunt
        </Button>
        <Button size="sm" disabled={!ready} onClick={() => setMode('nudge')}>Nudge</Button>
        <Button size="sm" disabled={!ready} icon={<Wand2 size={13} />} onClick={() => setMode('curse')}>Curse</Button>
      </div>
      {mode && (
        <Modal title={mode === 'nudge' ? 'Nudge a player' : 'Curse a player'} width="sm" onClose={() => setMode(null)}>
          <p className="mb-3 text-sm text-muted">{mode === 'nudge' ? 'Their next move becomes 1 tile longer or shorter.' : 'Their next roll will be re-rolled.'}</p>
          <div className="space-y-2">
            {targets.map((p) => (
              <div key={p.id} className="flex items-center gap-2 rounded-xl border border-line bg-panel-2/60 px-3 py-2">
                <span className="h-3 w-3 rounded-full" style={{ background: p.color }} />
                <span className="flex-1 text-sm font-semibold">{p.name}</span>
                {mode === 'nudge' ? (
                  <>
                    <Button size="sm" onClick={() => { setMode(null); void api.act({ type: 'ghostNudge', playerId: p.id, dir: -1 }); }}>−1</Button>
                    <Button size="sm" onClick={() => { setMode(null); void api.act({ type: 'ghostNudge', playerId: p.id, dir: 1 }); }}>+1</Button>
                  </>
                ) : (
                  <Button size="sm" disabled={p.rollMods.curse} onClick={() => { setMode(null); void api.act({ type: 'ghostCurse', playerId: p.id }); }}>{p.rollMods.curse ? 'Cursed' : 'Curse'}</Button>
                )}
              </div>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}
