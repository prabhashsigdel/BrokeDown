import { Sparkles } from 'lucide-react';
import { useState } from 'react';
import { CARDS, cardPlayableNow, isOwnable, rentCollector, tileDef, type CardInstance, type GameView } from '@brokedown/shared';
import { api } from '../net/store';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { CARD_STYLE } from './cardStyle';
import { asState } from './helpers';
import { ui } from './uiStore';

export function MyHand({ view }: { view: GameView }) {
  const me = view.players.find((p) => p.id === view.you);
  const [stealCard, setStealCard] = useState<CardInstance | null>(null);
  if (!me || me.status !== 'active') return null;
  const state = asState(view);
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
        <div className="flex flex-col gap-2">
          {me.cards.map((card) => {
            const def = CARDS[card.type];
            const { color, icon: Icon } = CARD_STYLE[card.type];
            const reaction = def.timing === 'reaction';
            const playable = cardPlayableNow(state, me.id, card.type);
            return (
              <div
                key={card.id}
                className={`relative flex items-center gap-3 rounded-xl border bg-panel-2 p-2.5 transition ${playable ? 'card-glow' : ''}`}
                style={{ borderColor: playable ? color : `${color}55`, ['--glow' as string]: `${color}aa` }}
              >
                <div className="grid h-11 w-11 shrink-0 place-items-center rounded-lg" style={{ background: `${color}22`, color }}>
                  <Icon size={24} strokeWidth={2.2} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-sm font-bold leading-tight" style={{ color }}>
                    {def.name}
                    {playable && <span className="rounded-full px-1.5 py-px text-[9px] font-bold uppercase tracking-wider text-black" style={{ background: color }}>Ready</span>}
                  </div>
                  <div className="mt-0.5 text-[11.5px] leading-snug text-muted">{def.description}</div>
                </div>
                {reaction ? (
                  <div className="shrink-0 rounded-md bg-white/5 px-2 py-1.5 text-center text-[10px] font-semibold leading-tight text-faint">Auto</div>
                ) : (
                  <button
                    disabled={!playable || usedCard}
                    onClick={() => play(card)}
                    className="shrink-0 rounded-lg px-3 py-2 text-xs font-bold text-black transition hover:brightness-110 disabled:opacity-30"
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
