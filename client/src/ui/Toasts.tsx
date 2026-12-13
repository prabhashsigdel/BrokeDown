import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { useStore } from '../net/store';

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex flex-col items-center gap-2 px-3" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto flex max-w-md animate-pop items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium shadow-xl backdrop-blur ${
            t.tone === 'error' ? 'border-danger/40 bg-[#2a0d17]/95 text-[#ffd6de]' : t.tone === 'success' ? 'border-money/40 bg-[#121a05]/95 text-[#ecfccb]' : 'border-line-strong bg-panel-2/95 text-ink'
          }`}
        >
          {t.tone === 'error' ? <AlertCircle size={16} className="shrink-0 text-danger" /> : t.tone === 'success' ? <CheckCircle2 size={16} className="shrink-0 text-money" /> : <Info size={16} className="shrink-0 text-muted" />}
          {t.text}
        </div>
      ))}
    </div>
  );
}
