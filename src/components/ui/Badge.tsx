import React from 'react';
import { clsx } from 'clsx';

export type BadgeVariant = 'default' | 'success' | 'warning' | 'error' | 'info';

export interface BadgeProps {
  variant?: BadgeVariant;
  children: React.ReactNode;
  className?: string;
}

const variantClasses: Record<BadgeVariant, string> = {
  default: 'bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-200',
  success: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20',
  warning: 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/20',
  error: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20',
  info: 'bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-600/20',
};

export function Badge({ variant = 'default', children, className }: BadgeProps) {
  return (
    <span
      className={clsx(
        'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium',
        variantClasses[variant],
        className,
      )}
    >
      {children}
    </span>
  );
}

function statusToVariant(status: string): BadgeVariant {
  const map: Record<string, BadgeVariant> = {
    draft: 'warning',
    live: 'success',
    published: 'success',
    active: 'success',
    scheduled: 'info',
    pending: 'warning',
    maintenance: 'warning',
    suspended: 'warning',
    failed: 'error',
    archived: 'default',
    retired: 'default',
  };
  return map[status.toLowerCase()] ?? 'default';
}

export interface StatusBadgeProps {
  status: string;
  className?: string;
}

export function StatusBadge({ status, className }: StatusBadgeProps) {
  return (
    <Badge variant={statusToVariant(status)} className={className}>
      {status.charAt(0).toUpperCase() + status.slice(1)}
    </Badge>
  );
}
