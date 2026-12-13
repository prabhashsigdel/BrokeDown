import { LogOut, RotateCcw, Trophy } from 'lucide-react';
import type { GameView } from '@brokedown/shared';
import { money } from '../lib/format';
import { api } from '../net/store';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { playerById } from './helpers';

export function EndScreen({ view, isHost, onClose }: { view: GameView; isHost: boolean; onClose: () => void }) {
  const winner = playerById(view, view.winnerId);
  const medals = ['🥇', '🥈', '🥉'];
  return (
    <Modal
      title={<span className="flex items-center gap-2"><Trophy size={20} className="text-gold" /> Game over</span>}
      accent="#a3e635"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" icon={<LogOut size={15} />} onClick={() => void api.leaveRoom()}>Leave</Button>
          <Button variant="secondary" onClick={onClose}>View board</Button>
          {isHost ? (
            <Button variant="primary" icon={<RotateCcw size={15} />} onClick={() => void api.rematch()}>Rematch</Button>
          ) : (
            <span className="text-xs text-faint">The host can start a rematch.</span>
          )}
        </>
      }
    >
      {winner && (
        <div className="mb-5 text-center">
          <div className="text-sm text-muted">{view.endReason === 'rounds' ? "Time's up! Richest player wins" : 'Last one standing'}</div>
          <div className="mt-1 font-display text-3xl font-bold" style={{ color: winner.color }}>
            {winner.id === view.you ? 'You win! 🎉' : `${winner.name} wins`}
          </div>
        </div>
      )}
      <ol className="space-y-2">
        {(view.standings ?? []).map((s) => {
          const p = playerById(view, s.playerId);
          if (!p) return null;
          return (
            <li key={s.playerId} className={`flex items-center gap-3 rounded-xl border px-3 py-2 ${s.rank === 1 ? 'border-gold/50 bg-gold/10' : 'border-line bg-panel-2/50'}`}>
              <span className="w-7 text-center text-lg">{medals[s.rank - 1] ?? <span className="text-sm text-muted">#{s.rank}</span>}</span>
              <span className="h-3 w-3 rounded-full" style={{ background: p.color }} />
              <span className="flex-1 font-semibold">{p.id === view.you ? `${p.name} (you)` : p.name}</span>
              <span className="font-display font-bold tabular">{p.status === 'active' ? money(s.netWorth) : p.status === 'left' ? 'Left' : 'Bankrupt'}</span>
            </li>
          );
        })}
      </ol>
    </Modal>
  );
}
