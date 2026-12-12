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
  leaseTile: number | null;
  auctionTile: number | null;
  bankruptcyConfirm: boolean;
  sidebarTab: 'log' | 'chat';
}

export const useUi = create<UiState>(() => ({
  selectedTile: null,
  picker: null,
  tradeWith: null,
  tradeOpen: false,
  leaseTile: null,
  auctionTile: null,
  bankruptcyConfirm: false,
  sidebarTab: 'log',
}));

export const ui = {
  selectTile: (tile: number | null) => useUi.setState({ selectedTile: tile }),
  pick: (picker: TilePicker | null) => useUi.setState({ picker, selectedTile: null }),
  openTrade: (withId: string | null) => useUi.setState({ tradeOpen: true, tradeWith: withId, selectedTile: null }),
  closeTrade: () => useUi.setState({ tradeOpen: false, tradeWith: null }),
  openLease: (tile: number | null) => useUi.setState({ leaseTile: tile, selectedTile: null }),
  openAuction: (tile: number | null) => useUi.setState({ auctionTile: tile, selectedTile: null }),
  confirmBankruptcy: (open: boolean) => useUi.setState({ bankruptcyConfirm: open }),
  setTab: (tab: 'log' | 'chat') => useUi.setState({ sidebarTab: tab }),
};
