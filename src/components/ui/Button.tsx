import React from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { Loader2 } from 'lucide-react';

export interface ButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'href'> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'destructive';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  as?: React.ElementType;
  /** Forwarded to the underlying element when used as a link. */
  href?: string;
  [key: string]: unknown;
}

const variantClasses: Record<NonNullable<ButtonProps['variant']>, string> = {
  primary:
    'bg-gradient-to-b from-indigo-500 to-indigo-600 text-white shadow-sm shadow-indigo-600/25 hover:from-indigo-600 hover:to-indigo-700 active:to-indigo-800 focus-visible:ring-indigo-500/40',
  secondary:
    'bg-white text-slate-700 border border-slate-300 shadow-sm hover:bg-slate-50 hover:text-slate-900 focus-visible:ring-indigo-500/30',
  ghost:
    'bg-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:ring-indigo-500/30',
  destructive:
    'bg-gradient-to-b from-rose-500 to-red-600 text-white shadow-sm shadow-red-600/25 hover:from-rose-600 hover:to-red-700 focus-visible:ring-red-500/40',
};

const sizeClasses: Record<NonNullable<ButtonProps['size']>, string> = {
  sm: 'h-8 px-3 text-sm gap-1.5',
  md: 'h-10 px-4 text-sm gap-2',
  lg: 'h-12 px-6 text-base gap-2',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className,
  children,
  as: Component = 'button',
  ...props
}: ButtonProps) {
  const isDisabled = disabled || loading;

  return (
    <Component
      disabled={isDisabled}
      className={twMerge(
        clsx(
          'inline-flex items-center justify-center rounded-lg font-semibold transition-all',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2',
          'disabled:pointer-events-none disabled:opacity-50',
          variantClasses[variant],
          sizeClasses[size],
          className,
        ),
      )}
      {...props}
    >
      {loading && <Loader2 className="animate-spin" size={size === 'lg' ? 18 : 16} />}
      {children}
    </Component>
  );
}
