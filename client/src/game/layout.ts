// Board geometry: 40 tiles around an 11x11 grid. Tile 0 (Start) is the bottom-right corner
// and play moves clockwise... visually counter-clockwise along the bottom like classic boards.

export type Side = 'bottom' | 'left' | 'top' | 'right' | 'corner';

export function gridPos(index: number): { row: number; col: number; side: Side } {
  if (index === 0) return { row: 11, col: 11, side: 'corner' };
  if (index < 10) return { row: 11, col: 11 - index, side: 'bottom' };
  if (index === 10) return { row: 11, col: 1, side: 'corner' };
  if (index < 20) return { row: 11 - (index - 10), col: 1, side: 'left' };
  if (index === 20) return { row: 1, col: 1, side: 'corner' };
  if (index < 30) return { row: 1, col: 1 + (index - 20), side: 'top' };
  if (index === 30) return { row: 1, col: 11, side: 'corner' };
  return { row: 1 + (index - 30), col: 11, side: 'right' };
}
