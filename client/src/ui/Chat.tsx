import { Send } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CHAT_MAX_LENGTH } from '@brokedown/shared';
import { api, useStore } from '../net/store';

export function Chat({ className = '' }: { className?: string }) {
  const chat = useStore((s) => s.chat);
  const you = useStore((s) => s.room?.you);
  const [text, setText] = useState('');
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat.length]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    setText('');
    const ok = await api.chat(t);
    if (!ok) setText(t);
  };

  return (
    <div className={`flex min-h-0 flex-col ${className}`}>
      <div ref={list} className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 py-2 text-sm">
        {chat.length === 0 && <div className="py-6 text-center text-xs text-faint">No messages yet. Say hi!</div>}
        {chat.map((m) =>
          m.playerId === null ? (
            <div key={m.id} className="text-center text-xs text-faint">
              {m.text}
            </div>
          ) : (
            <div key={m.id} className="break-words leading-snug">
              <span className="font-semibold" style={{ color: m.color }}>
                {m.playerId === you ? 'You' : m.name}
              </span>
              <span className="text-faint">: </span>
              <span className="text-ink/90">{m.text}</span>
            </div>
          ),
        )}
      </div>
      <form onSubmit={send} className="flex shrink-0 gap-2 border-t border-line p-2">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={CHAT_MAX_LENGTH}
          placeholder="Message…"
          aria-label="Chat message"
          className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-bg/60 px-3 text-sm outline-none focus:border-money/60"
        />
        <button type="submit" disabled={!text.trim()} className="grid h-9 w-9 place-items-center rounded-lg bg-panel-3 text-muted transition hover:text-ink disabled:opacity-40" aria-label="Send">
          <Send size={15} />
        </button>
      </form>
    </div>
  );
}
