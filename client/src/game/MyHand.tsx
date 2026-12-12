import { Sparkles } from 'lucide-react';
import { useState } from 'react';
import { CARDS, isOwnable, rentCollector, tileDef, type CardInstance, type GameView } from '@brokedown/shared';
import { api } from '../net/store';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { asState } from './helpers';
import { ui } from './uiStore';

const CARD_COLORS: Record<string, string> = {
  teleport: '#38bdf8',
  doubleRent: '#fbbf24',
  sabotage: '#f43f5e',
  luckyDice: '#22c55e',
  lawyer: '#94a3b8',
  steal: '#c084fc',
  bargain: '#2dd4bf',
  shield: '#60a5fa',
  insurance: '#a3e635',
  taxHaven: '#fb923c',
};

export function MyHand({ view }: { view: GameView }) {
  const me = view.players.find((p) => p.id === view.you);
  const [stealCard, setStealCard] = useState<CardInstance | null>(null);
  if (!me || me.status !== 'active') return null;
  const state = asState(view);
  const myTurn = view.turn.playerId === me.id;
  const usedCard = view.turn.cardsPlayed.includes(me.id);

  const play = (card: CardInstance) => {
    switch (card.type) {
      case 'teleport':
        ui.pick({ title: 'Pick a tile to teleport to', allowed: (t) => t !== me.position, onPick: (tile) => void api.act({ type: 'playCard', cardId: card.id, target: { tile } }) });
        return;
      case 'doubleRent':
        ui.pick({ title: 'Pick a property to double its rent', allowed: (t) => isOwnable(t) && rentCollector(state, t) === me.id, onPick: (tile) => void api.act({ type: 'playCard', cardId: card.id, target: { tile } }) });
        return;
      case 'sabotage':
        ui.pick({
          title: 'Pick an opponent building to destroy',
          allowed: (t) => {
            const ts = view.tiles[t];
            return !!ts && tileDef(t).type === 'country' && !!ts.owner && ts.owner !== me.id && ts.level > 0;
          },
          onPick: (tile) => void api.act({ type: 'playCard', cardId: card.id, target: { tile } }),
        });
        return;
      case 'steal':
        setStealCard(card);
        return;
      default:
        void api.act({ type: 'playCard', cardId: card.id });
    }
  };

  const victims = view.players.filter((p) => p.status === 'active' && p.id !== me.id && p.cardCount > 0);

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
          <Sparkles size={13} /> Your cards <span className="text-faint">{me.cards.length}/3</span>
        </h3>
        {usedCard && <span className="text-[11px] text-faint">Card used this turn</span>}
      </div>
      {me.cards.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line px-3 py-4 text-center text-xs text-faint">No cards. Pass Start or visit the Black Market to get some.</div>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          {me.cards.map((card) => {
            const def = CARDS[card.type];
            const color = CARD_COLORS[card.type] ?? '#94a3b8';
            const reaction = def.timing === 'reaction';
            return (
              <div key={card.id} className="group relative flex flex-col rounded-xl border bg-panel-2 p-2" style={{ borderColor: `${color}55` }}>
                <div className="mb-1 h-1 rounded-full" style={{ background: color }} />
                <div className="text-xs font-bold leading-tight" style={{ color }}>
                  {def.name}
                </div>
                <div className="mt-1 line-clamp-3 flex-1 text-[10.5px] leading-snug text-muted" title={def.description}>
                  {def.description}
                </div>
                {reaction ? (
                  <div className="mt-1.5 rounded-md bg-white/5 py-1 text-center text-[10px] font-semibold text-faint">Auto when needed</div>
                ) : (
                  <button
                    disabled={!myTurn || usedCard || view.phase !== 'playing'}
                    onClick={() => play(card)}
                    className="mt-1.5 rounded-md py-1 text-[11px] font-bold text-[#0b1020] transition hover:brightness-110 disabled:opacity-30"
                    style={{ background: color }}
                  >
                    Play
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
      {stealCard && (
        <Modal title="Pickpocket: steal from whom?" onClose={() => setStealCard(null)} width="sm">
          {victims.length === 0 ? (
            <p className="text-sm text-muted">Nobody has any cards to steal right now.</p>
          ) : (
            <div className="space-y-2">
              {victims.map((v) => (
                <Button
                  key={v.id}
                  block
                  onClick={() => {
                    void api.act({ type: 'playCard', cardId: stealCard.id, target: { playerId: v.id } });
                    setStealCard(null);
                  }}
                >
                  <span className="h-3 w-3 rounded-full" style={{ background: v.color }} /> {v.name} · {v.cardCount} card{v.cardCount === 1 ? '' : 's'}
                </Button>
              ))}
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
