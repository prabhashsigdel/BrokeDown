const PIPS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [[30, 30], [70, 70]],
  3: [[28, 28], [50, 50], [72, 72]],
  4: [[30, 30], [70, 30], [30, 70], [70, 70]],
  5: [[29, 29], [71, 29], [50, 50], [29, 71], [71, 71]],
  6: [[30, 27], [70, 27], [30, 50], [70, 50], [30, 73], [70, 73]],
};

/**
 * A die with a lit top face, a darker lower bevel and sunken pips, so it reads as a
 * solid object on the dark board. `size` is any CSS length.
 */
export function Die({ value, rollKey, size = '64px' }: { value: number; rollKey: string; size?: string }) {
  return (
    <svg key={rollKey} viewBox="0 0 100 100" style={{ width: size, height: size }} className="dice-roll drop-shadow-[0_10px_14px_rgba(0,0,0,0.55)]" role="img" aria-label={`Die showing ${value}`}>
      <defs>
        <linearGradient id="die-body" x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.65" stopColor="#eef1f6" />
          <stop offset="1" stopColor="#c9d1de" />
        </linearGradient>
        <radialGradient id="die-pip" cx="0.4" cy="0.35" r="0.75">
          <stop offset="0" stopColor="#334155" />
          <stop offset="1" stopColor="#0b1020" />
        </radialGradient>
      </defs>
      <rect x="4" y="6" width="92" height="90" rx="22" fill="#9aa5b8" />
      <rect x="4" y="3" width="92" height="88" rx="22" fill="url(#die-body)" />
      <rect x="9" y="7" width="82" height="40" rx="18" fill="#ffffff" opacity="0.55" />
      {(PIPS[value] ?? []).map(([cx, cy], i) => (
        <circle key={i} cx={cx} cy={cy - 2} r="8.5" fill="url(#die-pip)" />
      ))}
    </svg>
  );
}
