export function Logo({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  const text = size === 'lg' ? 'text-5xl sm:text-6xl' : size === 'md' ? 'text-2xl' : 'text-lg';
  return (
    <span className={`font-display font-bold tracking-tight ${text}`}>
      {/* One colour; the weight change splits the two words. */}
      Broke<span className="font-medium">Down</span>
    </span>
  );
}
