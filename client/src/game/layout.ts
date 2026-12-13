// Board geometry: 40 tiles around an 11x11 grid. Tile 0 (Start) is the top-left corner and
// play moves clockwise: along the top row, down the right side, back along the bottom row
// (right to left) and up the left side to Start.
//   Start (0) top-left, Detained (10) top-right, World Summit (20) bottom-right, Deported (30) bottom-left.

export type Side = 'bottom' | 'left' | 'top' | 'right' | 'corner';

export function gridPos(index: number): { row: number; col: number; side: Side } {
  if (index === 0) return { row: 1, col: 1, side: 'corner' };
  if (index < 10) return { row: 1, col: 1 + index, side: 'top' };
  if (index === 10) return { row: 1, col: 11, side: 'corner' };
  if (index < 20) return { row: 1 + (index - 10), col: 11, side: 'right' };
  if (index === 20) return { row: 11, col: 11, side: 'corner' };
  if (index < 30) return { row: 11, col: 11 - (index - 20), side: 'bottom' };
  if (index === 30) return { row: 11, col: 1, side: 'corner' };
  return { row: 11 - (index - 30), col: 1, side: 'left' };
}

// ---------------------------------------------------------------------------
// Grid measurements shared by the board grid and the token layer above it.
// ---------------------------------------------------------------------------

/** Corner tiles are this many times as deep as a normal tile is wide. */
export const CORNER_UNITS = 1.55;
/** Grid units across the board: two corners plus nine normal tiles. */
const BOARD_UNITS = CORNER_UNITS * 2 + 9;
export const BOARD_PAD_PX = 6;
export const BOARD_GAP_PX = 4;
export const GRID_TEMPLATE = `${CORNER_UNITS}fr repeat(9, 1fr) ${CORNER_UNITS}fr`;

/** Start of grid column/row `n` (1-11) in grid units. */
function unitStart(n: number): number {
  if (n <= 1) return 0;
  if (n >= 11) return CORNER_UNITS + 9;
  return CORNER_UNITS + (n - 2);
}

/**
 * Where tokens stand on a tile, as a CSS length inside a container that is the
 * board's size. Tokens sit on the tile's inner edge (the side facing the middle of
 * the board) so they never cover the tile's name or price.
 */
function axis(n: number, units: number): string {
  const inner = `(100% - ${2 * BOARD_PAD_PX + 10 * BOARD_GAP_PX}px)`;
  return `(${BOARD_PAD_PX + (n - 1) * BOARD_GAP_PX}px + ${inner} * ${(units / BOARD_UNITS).toFixed(5)})`;
}

const EDGE_IN = CORNER_UNITS - 0.08;
const EDGE_OUT = CORNER_UNITS + 9 + 0.08;
const CORNER_IN = CORNER_UNITS - 0.17;

export function tokenAnchor(index: number): { x: string; y: string } {
  const { row, col, side } = gridPos(index);
  const along = (n: number) => unitStart(n) + 0.5;
  let ux: number;
  let uy: number;
  if (side === 'top') [ux, uy] = [along(col), EDGE_IN];
  else if (side === 'bottom') [ux, uy] = [along(col), EDGE_OUT];
  else if (side === 'left') [ux, uy] = [EDGE_IN, along(row)];
  else if (side === 'right') [ux, uy] = [EDGE_OUT, along(row)];
  else {
    ux = col === 1 ? CORNER_IN : BOARD_UNITS - CORNER_IN;
    uy = row === 1 ? CORNER_IN : BOARD_UNITS - CORNER_IN;
  }
  return { x: axis(col, ux).replace('100%', '100cqw'), y: axis(row, uy).replace('100%', '100cqh') };
}
