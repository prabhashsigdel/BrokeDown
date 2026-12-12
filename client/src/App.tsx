import { useStore } from './net/store';
import { Game } from './pages/Game';
import { Home } from './pages/Home';
import { Lobby } from './pages/Lobby';
import { ConnectionBadge } from './ui/ConnectionBadge';
import { Toasts } from './ui/Toasts';

export function App() {
  const room = useStore((s) => s.room);
  const rejoining = useStore((s) => s.rejoining);
  let page;
  if (room && room.phase === 'lobby') page = <Lobby room={room} />;
  else if (room) page = <Game room={room} />;
  else if (rejoining) page = <div className="grid h-full place-items-center text-muted">Rejoining your game…</div>;
  else page = <Home />;
  return (
    <>
      {page}
      <Toasts />
      <ConnectionBadge />
    </>
  );
}
