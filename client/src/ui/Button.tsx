import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'gold';
type Size = 'sm' | 'md' | 'lg';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-lime text-black hover:bg-[#bef264] shadow-[0_6px_20px_-8px_rgb(163_230_53/0.6)]',
  // Same accent as primary: the app has one highlight colour.
  gold: 'bg-lime text-black hover:bg-[#bef264] shadow-[0_6px_20px_-8px_rgb(163_230_53/0.6)]',
  secondary: 'bg-panel-3 text-ink hover:bg-[#2a2a2a] border border-line-strong',
  ghost: 'text-muted hover:text-ink hover:bg-white/5',
  danger: 'bg-danger/90 text-white hover:bg-danger',
};
const SIZES: Record<Size, string> = {
  sm: 'h-8 px-3 text-xs gap-1.5 rounded-lg',
  md: 'h-10 px-4 text-sm gap-2 rounded-xl',
  lg: 'h-12 px-6 text-base gap-2 rounded-xl',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: ReactNode;
  block?: boolean;
}

export function Button({ variant = 'secondary', size = 'md', icon, block, className = '', children, type = 'button', ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex select-none items-center justify-center font-semibold transition-all duration-150 active:scale-[0.97] disabled:opacity-40 disabled:active:scale-100 ${VARIANTS[variant]} ${SIZES[size]} ${block ? 'w-full' : ''} ${className}`}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
}
