const PIPS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [[28, 28], [72, 72]],
  3: [[25, 25], [50, 50], [75, 75]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]],
  5: [[26, 26], [74, 26], [50, 50], [26, 74], [74, 74]],
  6: [[28, 24], [72, 24], [28, 50], [72, 50], [28, 76], [72, 76]],
};

export function Die({ value, rollKey, size = 44 }: { value: number; rollKey: string; size?: number }) {
  return (
    <svg key={rollKey} width={size} height={size} viewBox="0 0 100 100" className="dice-roll drop-shadow-[0_6px_10px_rgba(0,0,0,0.5)]" role="img" aria-label={`Die showing ${value}`}>
      <rect x="4" y="4" width="92" height="92" rx="20" fill="#f8fafc" />
      <rect x="4" y="4" width="92" height="92" rx="20" fill="none" stroke="#cbd5e1" strokeWidth="3" />
      {(PIPS[value] ?? []).map(([cx, cy], i) => (
        <circle key={i} cx={cx} cy={cy} r="9" fill="#0f172a" />
      ))}
    </svg>
  );
}
