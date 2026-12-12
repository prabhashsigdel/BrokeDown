import type { GameState, GameView, ViewPlayer } from '@brokedown/shared';

/**
 * Rule helpers in the shared package take a GameState. A GameView has the same
 * shape minus hidden fields those helpers never read, so this cast is safe.
 */
export const asState = (view: GameView): GameState => view as unknown as GameState;

export function playerById(view: GameView, id: string | null | undefined): ViewPlayer | undefined {
  return id ? view.players.find((p) => p.id === id) : undefined;
}
