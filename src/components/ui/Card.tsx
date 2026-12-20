import React from 'react';
import { clsx } from 'clsx';

// Sub-components

export interface CardHeaderProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}

export function CardHeader({ title, subtitle, action, className }: CardHeaderProps) {
  return (
    <div className={clsx('flex items-start justify-between px-6 py-4', className)}>
      <div>
        <h3 className="text-base font-semibold text-gray-900">{title}</h3>
        {subtitle && <p className="mt-0.5 text-sm text-gray-500">{subtitle}</p>}
      </div>
      {action && <div className="ml-4 shrink-0">{action}</div>}
    </div>
  );
}

export interface CardBodyProps {
  children: React.ReactNode;
  className?: string;
}

export function CardBody({ children, className }: CardBodyProps) {
  return <div className={clsx('px-6 py-4', className)}>{children}</div>;
}

export interface CardFooterProps {
  children: React.ReactNode;
  className?: string;
}

export function CardFooter({ children, className }: CardFooterProps) {
  return (
    <div
      className={clsx(
        'flex items-center justify-end gap-2 border-t border-gray-100 px-6 py-3',
        className,
      )}
    >
      {children}
    </div>
  );
}

// Main Card component

export interface CardProps {
  header?: {
    title: React.ReactNode;
    subtitle?: React.ReactNode;
    action?: React.ReactNode;
  };
  footer?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}

export function Card({ header, footer, children, className }: CardProps) {
  return (
    <div
      className={clsx(
        'rounded-2xl border border-slate-200 bg-white shadow-soft',
        className,
      )}
    >
      {header && (
        <>
          <CardHeader
            title={header.title}
            subtitle={header.subtitle}
            action={header.action}
          />
          <div className="border-t border-gray-100" />
        </>
      )}
      {children && <CardBody>{children}</CardBody>}
      {footer && <CardFooter>{footer}</CardFooter>}
    </div>
  );
}
