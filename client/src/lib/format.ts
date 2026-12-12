export const money = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;

export const signedMoney = (n: number): string => `${n >= 0 ? '+' : '−'}${money(Math.abs(n))}`;

export function plural(n: number, word: string, pluralWord = `${word}s`): string {
  return `${n} ${n === 1 ? word : pluralWord}`;
}

/** Readable text color (dark or light) for a background color like #rrggbb. */
export function textOn(hex: string): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#0b1020' : '#ffffff';
}
