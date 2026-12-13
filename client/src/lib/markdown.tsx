import type { ReactNode } from 'react';

// A small Markdown renderer for our own rulebook (docs/RULES.md). It covers only what
// that file uses: ## / ### headings, paragraphs, nested - and 1. lists, tables, and
// **bold**, *italic* and `code` inside text. It builds React elements directly, so no
// HTML string is ever injected into the page.

export interface MdHeading {
  id: string;
  text: string;
  level: 2 | 3;
}

interface ListItem {
  text: string;
  children: ListBlock | null;
  /** Text that continues the item after its nested list. */
  after: string;
}
interface ListBlock {
  ordered: boolean;
  items: ListItem[];
}
type Block =
  | { kind: 'heading'; heading: MdHeading }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; list: ListBlock }
  | { kind: 'table'; head: string[]; rows: string[][] };

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const LIST_ITEM = /^(\s*)([-*]|\d+\.)\s+(.*)$/;

function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim());
}

/** Read a run of list lines starting at `start`. Returns the block and the next line index. */
function parseList(lines: string[], start: number): [ListBlock, number] {
  const root: ListBlock = { ordered: /^\s*\d+\./.test(lines[start] ?? ''), items: [] };
  // Open lists by depth; an item's text continues on lines indented to its content.
  const stack: { block: ListBlock; indent: number }[] = [{ block: root, indent: (lines[start] ?? '').search(/\S/) }];
  let i = start;
  for (; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (line.trim() === '') break;
    const m = LIST_ITEM.exec(line);
    const indent = line.search(/\S/);
    if (m) {
      while (stack.length > 1 && indent < (stack[stack.length - 1]?.indent ?? 0)) stack.pop();
      let top = stack[stack.length - 1]!;
      if (indent > top.indent) {
        const parent = top.block.items[top.block.items.length - 1];
        if (parent) {
          parent.children = { ordered: /\d/.test(m[2] ?? ''), items: [] };
          stack.push({ block: parent.children, indent });
          top = stack[stack.length - 1]!;
        }
      }
      top.block.items.push({ text: m[3] ?? '', children: null, after: '' });
      continue;
    }
    // Continuation line: attach to the last item whose content starts at or before this indent.
    let target = stack[stack.length - 1]!;
    for (let d = stack.length - 1; d >= 0; d--) {
      const s = stack[d]!;
      if (indent >= s.indent + 2) {
        target = s;
        break;
      }
    }
    const last = target.block.items[target.block.items.length - 1];
    if (last && last.children) last.after += `${last.after ? ' ' : ''}${line.trim()}`;
    else if (last) last.text += ` ${line.trim()}`;
  }
  return [root, i];
}

export function parseMarkdown(md: string): Block[] {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ kind: 'paragraph', text: para.join(' ') });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();
    if (trimmed === '') {
      flush();
      continue;
    }
    const h = /^(#{2,3})\s+(.*)$/.exec(trimmed);
    if (h) {
      flush();
      const text = h[2] ?? '';
      blocks.push({ kind: 'heading', heading: { id: slugify(text), text, level: (h[1]?.length === 2 ? 2 : 3) as 2 | 3 } });
      continue;
    }
    if (trimmed.startsWith('|')) {
      flush();
      const head = cells(trimmed);
      const rows: string[][] = [];
      i += 2; // skip the |---| separator row
      for (; i < lines.length && (lines[i] ?? '').trim().startsWith('|'); i++) rows.push(cells(lines[i] ?? ''));
      i -= 1;
      blocks.push({ kind: 'table', head, rows });
      continue;
    }
    if (LIST_ITEM.test(line)) {
      flush();
      const [list, next] = parseList(lines, i);
      blocks.push({ kind: 'list', list });
      i = next - 1;
      continue;
    }
    para.push(trimmed);
  }
  flush();
  return blocks;
}

/** **bold**, *italic* and `code` inside a line of text. */
export function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith('**')) out.push(<strong key={k++} className="font-semibold text-ink">{t.slice(2, -2)}</strong>);
    else if (t.startsWith('`')) out.push(<code key={k++} className="rounded bg-white/10 px-1 py-px text-[0.92em]">{t.slice(1, -1)}</code>);
    else out.push(<em key={k++}>{t.slice(1, -1)}</em>);
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function List({ list }: { list: ListBlock }) {
  const Tag = list.ordered ? 'ol' : 'ul';
  return (
    <Tag className={`space-y-1.5 pl-5 ${list.ordered ? 'list-decimal' : 'list-disc'} marker:text-faint`}>
      {list.items.map((item, i) => (
        <li key={i} className="pl-1">
          {inline(item.text)}
          {item.children && (
            <div className="mt-1.5">
              <List list={item.children} />
            </div>
          )}
          {item.after && <div className="mt-1.5">{inline(item.after)}</div>}
        </li>
      ))}
    </Tag>
  );
}

export function MarkdownBlocks({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {blocks.map((b, i) => {
        switch (b.kind) {
          case 'heading':
            return b.heading.level === 2 ? (
              <h2 key={i} id={b.heading.id} className="scroll-mt-4 pt-6 font-display text-2xl font-bold tracking-[-0.02em] text-ink first:pt-0">
                {b.heading.text}
              </h2>
            ) : (
              <h3 key={i} id={b.heading.id} className="scroll-mt-4 pt-2 font-display text-lg font-semibold text-ink">
                {b.heading.text}
              </h3>
            );
          case 'paragraph':
            return <p key={i}>{inline(b.text)}</p>;
          case 'list':
            return <List key={i} list={b.list} />;
          case 'table':
            return (
              <div key={i} className="overflow-x-auto rounded-xl border border-line">
                <table className="w-full border-collapse text-left text-sm">
                  <thead className="bg-white/[0.04] text-xs uppercase tracking-wider text-muted">
                    <tr>
                      {b.head.map((h, j) => (
                        <th key={j} className="px-3 py-2 font-semibold">
                          {inline(h)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r, j) => (
                      <tr key={j} className="border-t border-line align-top">
                        {r.map((c, k) => (
                          <td key={k} className="px-3 py-2">
                            {inline(c)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </>
  );
}
