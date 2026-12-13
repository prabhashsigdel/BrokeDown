import { create } from 'zustand';

export interface TilePicker {
  title: string;
  /** Which tiles can be picked. */
  allowed: (tile: number) => boolean;
  onPick: (tile: number) => void;
}

interface UiState {
  selectedTile: number | null;
  picker: TilePicker | null;
  tradeWith: string | null;
  tradeOpen: boolean;
  /** A property to put in the trade straight away (yours to give, or theirs to ask for). */
  tradeTile: number | null;
  leaseTile: number | null;
  auctionTile: number | null;
  bankruptcyConfirm: boolean;
  sidebarTab: 'log' | 'chat';
  /** True while a token is still walking to its tile; decision popups wait for it. */
  tokensMoving: boolean;
}

export const useUi = create<UiState>(() => ({
  selectedTile: null,
  picker: null,
  tradeWith: null,
  tradeOpen: false,
  tradeTile: null,
  leaseTile: null,
  auctionTile: null,
  bankruptcyConfirm: false,
  sidebarTab: 'log',
  tokensMoving: false,
}));

export const ui = {
  selectTile: (tile: number | null) => useUi.setState({ selectedTile: tile }),
  pick: (picker: TilePicker | null) => useUi.setState({ picker, selectedTile: null }),
  openTrade: (withId: string | null, tile: number | null = null) => useUi.setState({ tradeOpen: true, tradeWith: withId, tradeTile: tile, selectedTile: null }),
  closeTrade: () => useUi.setState({ tradeOpen: false, tradeWith: null, tradeTile: null }),
  openLease: (tile: number | null) => useUi.setState({ leaseTile: tile, selectedTile: null }),
  openAuction: (tile: number | null) => useUi.setState({ auctionTile: tile, selectedTile: null }),
  confirmBankruptcy: (open: boolean) => useUi.setState({ bankruptcyConfirm: open }),
  setTab: (tab: 'log' | 'chat') => useUi.setState({ sidebarTab: tab }),
  setTokensMoving: (moving: boolean) => useUi.setState({ tokensMoving: moving }),
};
