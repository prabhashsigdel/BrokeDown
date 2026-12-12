// What each client is allowed to see. Hidden information: other players' ability
// cards, the RNG state (which would let a client predict dice), and the order of
// the World News deck.

import type { GameState, Player, PlayerId } from './types.js';

export interface ViewPlayer extends Player {
  cardCount: number;
}

export interface GameView extends Omit<GameState, 'rng' | 'eventDeck' | 'players'> {
  players: ViewPlayer[];
  /** The player this view was made for (null for spectators). */
  you: PlayerId | null;
  eventsLeftInDeck: number;
}

export function viewFor(state: GameState, viewer: PlayerId | null): GameView {
  const { rng: _rng, eventDeck, players, ...rest } = state;
  void _rng;
  const showAll = state.phase === 'ended';
  return {
    ...structuredClone(rest),
    players: players.map((p) => ({
      ...structuredClone(p),
      cards: showAll || p.id === viewer ? structuredClone(p.cards) : [],
      cardCount: p.cards.length,
    })),
    you: viewer,
    eventsLeftInDeck: eventDeck.length,
  };
}
