import { BookOpen, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
// The in-game guide is the rulebook itself, so the two can never disagree.
import rulesMarkdown from '../../../docs/RULES.md?raw';
import { MarkdownBlocks, parseMarkdown } from '../lib/markdown';
import { Button } from './Button';

/** The rulebook from its first section on (the title and developer note above it are skipped). */
const RULES = rulesMarkdown.slice(Math.max(0, rulesMarkdown.indexOf('\n## ') + 1));

/** "How to play" button that opens the full rules. */
export function HowToPlayButton({ size = 'sm' }: { size?: 'sm' | 'md' }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size={size} variant="secondary" icon={<BookOpen size={size === 'sm' ? 14 : 16} />} onClick={() => setOpen(true)}>
        How to play
      </Button>
      {open && <HowToPlay onClose={() => setOpen(false)} />}
    </>
  );
}

function HowToPlay({ onClose }: { onClose: () => void }) {
  const blocks = useMemo(() => parseMarkdown(RULES), []);
  const sections = blocks.flatMap((b) => (b.kind === 'heading' && b.heading.level === 2 ? [b.heading] : []));
  const [active, setActive] = useState(sections[0]?.id ?? '');
  const scroller = useRef<HTMLDivElement>(null);
  /** After a menu jump, keep that section highlighted instead of guessing from the scroll position. */
  const jumpedAt = useRef(0);
  const closeBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Highlight the section being read in the menu.
  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    const onScroll = () => {
      if (performance.now() - jumpedAt.current < 400) return;
      // At the very bottom the last sections can't reach the top, so pick the last one.
      if (root.scrollTop + root.clientHeight >= root.scrollHeight - 2) {
        setActive(sections[sections.length - 1]?.id ?? '');
        return;
      }
      const top = root.getBoundingClientRect().top + 24;
      let current = sections[0]?.id ?? '';
      for (const s of sections) {
        const el = root.querySelector(`#${CSS.escape(s.id)}`);
        if (el && el.getBoundingClientRect().top <= top) current = s.id;
      }
      setActive(current);
    };
    root.addEventListener('scroll', onScroll, { passive: true });
    return () => root.removeEventListener('scroll', onScroll);
  }, [sections]);

  const jump = (id: string) => {
    jumpedAt.current = performance.now();
    scroller.current?.querySelector(`#${CSS.escape(id)}`)?.scrollIntoView({ block: 'start' });
    setActive(id);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-stretch justify-center bg-black/80 p-0 sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="how-to-play-title" className="flex h-full w-full max-w-6xl animate-pop flex-col overflow-hidden border border-line-strong bg-panel sm:rounded-3xl">
        <header className="flex shrink-0 items-center gap-3 border-b border-line px-5 py-4 sm:px-7">
          <BookOpen size={20} className="text-lime" />
          <h1 id="how-to-play-title" className="flex-1 font-display text-xl font-bold">
            How to play
          </h1>
          <button ref={closeBtn} type="button" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-lg text-muted transition-colors duration-150 hover:bg-white/10 hover:text-ink" aria-label="Close">
            <X size={18} />
          </button>
        </header>

        <div className="flex min-h-0 flex-1">
          <nav aria-label="Rules sections" className="hidden w-60 shrink-0 overflow-y-auto border-r border-line p-3 md:block">
            <ul className="space-y-0.5">
              {sections.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => jump(s.id)}
                    className={`w-full rounded-lg px-3 py-2 text-left text-sm transition-colors duration-150 ${active === s.id ? 'bg-lime/15 font-semibold text-ink' : 'text-muted hover:bg-white/5 hover:text-ink'}`}
                    aria-current={active === s.id ? 'true' : undefined}
                  >
                    {s.text}
                  </button>
                </li>
              ))}
            </ul>
          </nav>

          <div ref={scroller} className="min-w-0 flex-1 overflow-y-auto px-5 py-6 sm:px-10 sm:py-8">
            <article className="mx-auto max-w-3xl space-y-4 text-[15px] leading-relaxed text-ink/85">
              <MarkdownBlocks blocks={blocks} />
            </article>
          </div>
        </div>
      </div>
    </div>
  );
}
