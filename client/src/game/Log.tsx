import { useEffect, useRef } from 'react';
import type { GameView, LogEntry } from '@brokedown/shared';

const KIND_COLOR: Record<LogEntry['kind'], string> = {
  // White text throughout; only money (lime) and trouble (red) stand out.
  info: 'text-ink/85',
  money: 'text-lime',
  move: 'text-ink/65',
  event: 'text-ink',
  card: 'text-ink',
  ghost: 'text-ink',
  trade: 'text-ink',
  auction: 'text-ink',
  danger: 'text-[#fda4af]',
  system: 'text-faint',
};

export function GameLog({ view }: { view: GameView }) {
  const ref = useRef<HTMLDivElement>(null);
  const last = view.log[view.log.length - 1]?.id;
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [last]);
  return (
    <div ref={ref} className="h-full space-y-1 overflow-y-auto px-3 py-2 text-[12.5px] leading-snug">
      {view.log.map((l) => (
        <div key={l.id} className={KIND_COLOR[l.kind]}>
          {l.text}
        </div>
      ))}
    </div>
  );
}
