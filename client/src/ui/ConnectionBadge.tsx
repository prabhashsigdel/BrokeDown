import { useStore } from '../net/store';

export function ConnectionBadge() {
  const status = useStore((s) => s.status);
  if (status === 'connected') return null;
  return (
    <div className="fixed bottom-3 left-1/2 z-[55] -translate-x-1/2 rounded-full border border-gold/40 bg-[#2a1f05]/95 px-4 py-1.5 text-xs font-semibold text-gold shadow-lg">
      {status === 'connecting' ? 'Connecting…' : 'Connection lost. Reconnecting…'}
    </div>
  );
}
