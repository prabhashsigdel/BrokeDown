import { ArrowLeftRight, LogOut, MessageSquare, ScrollText } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { RoomInfo, Trade } from '@brokedown/shared';
import { api, useStore } from '../net/store';
import { Board } from '../game/Board';
import { MyProperties } from '../game/MyProperties';
import { CenterPanel } from '../game/CenterPanel';
import { IncomingTradePopup, LeaseModal, OffersPanel, TradeModal } from '../game/Deals';
import { AuctionDialog, PendingDialog } from '../game/Decisions';
import { EndScreen } from '../game/EndScreen';
import { GameLog } from '../game/Log';
import { MyHand } from '../game/MyHand';
import { PlayerList } from '../game/PlayerList';
import { PropertyModal } from '../game/PropertyModal';
import { DebtBar, GhostBar } from '../game/StatusBars';
import { ui, useUi } from '../game/uiStore';
import { Button } from '../ui/Button';
import { Chat } from '../ui/Chat';
import { Logo } from '../ui/Logo';
import { HowToPlayButton } from '../ui/HowToPlay';
import { Modal } from '../ui/Modal';

export function Game({ room }: { room: RoomInfo }) {
  const view = useStore((s) => s.game);
  const unread = useStore((s) => s.unreadChat);
  const { selectedTile, tradeOpen, tradeWith, tradeTile, leaseTile, sidebarTab, tokensMoving } = useUi();
  const [counter, setCounter] = useState<Trade | null>(null);
  const [endOpen, setEndOpen] = useState(true);
  const [leaveOpen, setLeaveOpen] = useState(false);

  useEffect(() => {
    api.setChatOpen(sidebarTab === 'chat');
    return () => api.setChatOpen(false);
  }, [sidebarTab]);

  if (!view) {
    return <div className="grid h-full place-items-center text-muted">Loading game…</div>;
  }

  const me = view.players.find((p) => p.id === view.you);
  const isHost = room.hostId === room.you;
  const canTrade = me?.status === 'active' && view.phase === 'playing' && view.players.filter((p) => p.status === 'active').length > 1;

  const sidebar = (
    <div className="flex h-full min-h-[320px] flex-col overflow-hidden rounded-2xl border border-line bg-panel/70">
      <div className="flex shrink-0 border-b border-line">
        {(['log', 'chat'] as const).map((tab) => (
          <button key={tab} onClick={() => ui.setTab(tab)} className={`flex flex-1 items-center justify-center gap-1.5 py-2.5 text-sm font-semibold transition ${sidebarTab === tab ? 'border-b-2 border-money text-ink' : 'text-muted hover:text-ink'}`}>
            {tab === 'log' ? <ScrollText size={15} /> : <MessageSquare size={15} />}
            {tab === 'log' ? 'Game log' : 'Chat'}
            {tab === 'chat' && unread > 0 && <span className="rounded-full bg-lime px-1.5 text-[10px] font-bold text-black">{unread}</span>}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1">{sidebarTab === 'log' ? <GameLog view={view} /> : <Chat className="h-full" />}</div>
    </div>
  );

  return (
    <div className="flex min-h-full flex-col px-2 py-2 sm:px-5 sm:py-3">
      <header className="mb-2 flex items-center justify-between gap-3 px-1">
        <div className="flex items-center gap-3">
          <Logo size="sm" />
          <span className="hidden rounded-md bg-panel-2 px-2 py-0.5 font-display text-xs font-semibold tracking-[0.2em] text-muted sm:inline">{room.code}</span>
        </div>
        <div className="flex items-center gap-1">
          <HowToPlayButton />
          {canTrade && (
            <Button size="sm" icon={<ArrowLeftRight size={14} />} onClick={() => ui.openTrade(null)}>
              Trade
            </Button>
          )}
          <Button size="sm" variant="ghost" icon={<LogOut size={14} />} onClick={() => (view.phase === 'playing' && me?.status === 'active' ? setLeaveOpen(true) : void api.leaveRoom())}>
            Leave
          </Button>
        </div>
      </header>

      <div className="grid flex-1 gap-4 xl:grid-cols-[290px_minmax(0,1fr)_360px] 2xl:grid-cols-[340px_minmax(0,1fr)_420px]">
        {/* Left column: players, your cards and your properties, filling the full height. */}
        <aside className="order-2 flex flex-col gap-3 xl:order-1 xl:max-h-[calc(100dvh-4.5rem)]">
          <PlayerList view={view} hostId={room.hostId} kickVote={room.kickVote} />
          {me?.status === 'active' && (
            <div className="rounded-2xl border border-line bg-panel/70 p-3">
              <MyHand view={view} />
            </div>
          )}
          <MyProperties view={view} />
        </aside>

        <main className="order-1 mx-auto w-full max-w-[min(100%,calc(100dvh-4.5rem))] xl:order-2">
          <Board view={view}>
            <CenterPanel view={view} />
          </Board>
        </main>

        <aside className="order-3 flex flex-col gap-3 xl:max-h-[calc(100dvh-4.5rem)]">
          <DebtBar view={view} />
          <GhostBar view={view} />
          <OffersPanel view={view} onCounter={(t) => setCounter(t)} />
          <div className="min-h-0 flex-1 xl:min-h-[260px]">{sidebar}</div>
        </aside>
      </div>

      {/* Dialogs */}
      {/* Decisions wait until the token has landed, so you see where you are first. */}
      {!tokensMoving && <AuctionDialog view={view} />}
      {!tokensMoving && <PendingDialog view={view} />}
      {/* Waits while a token moves or while you have a decision of your own open. */}
      <IncomingTradePopup view={view} paused={tokensMoving || view.pending?.playerId === view.you || !!counter || tradeOpen} onCounter={(t) => setCounter(t)} />
      {selectedTile !== null && <PropertyModal view={view} tile={selectedTile} onClose={() => ui.selectTile(null)} />}
      {tradeOpen && <TradeModal view={view} initialWith={tradeWith} initialTile={tradeTile} onClose={() => ui.closeTrade()} />}
      {counter && (
        <TradeModal
          view={view}
          initialWith={counter.fromId}
          prefill={counter}
          onClose={() => setCounter(null)}
          onSent={() => {
            if (view.trades.some((t) => t.id === counter.id)) void api.act({ type: 'respondTrade', tradeId: counter.id, accept: false });
          }}
        />
      )}
      {leaseTile !== null && <LeaseModal view={view} tile={leaseTile} onClose={() => ui.openLease(null)} />}
      {view.phase === 'ended' && endOpen && <EndScreen view={view} isHost={isHost} onClose={() => setEndOpen(false)} />}
      {view.phase === 'ended' && !endOpen && (
        <div className="fixed bottom-4 left-1/2 z-40 -translate-x-1/2">
          <Button variant="gold" onClick={() => setEndOpen(true)}>Show results</Button>
        </div>
      )}
      {leaveOpen && (
        <Modal
          title="Leave the game?"
          width="sm"
          onClose={() => setLeaveOpen(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setLeaveOpen(false)}>Stay</Button>
              <Button variant="danger" onClick={() => { setLeaveOpen(false); void api.leaveRoom(); }}>Leave and forfeit</Button>
            </>
          }
        >
          <p className="text-sm leading-relaxed">Leaving mid-game counts as bankruptcy: your properties go back to the bank and you can't rejoin. If you just need a break, keep the tab open. You can also close it and come back with the same link; the game auto-plays for you meanwhile.</p>
        </Modal>
      )}
    </div>
  );
}
