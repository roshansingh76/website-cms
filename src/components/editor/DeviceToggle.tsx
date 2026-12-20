'use client';

import React from 'react';
import { clsx } from 'clsx';
import { Smartphone, Tablet, Monitor } from 'lucide-react';

export type DeviceSize = 'mobile' | 'tablet' | 'desktop';

export interface DeviceToggleProps {
  value: DeviceSize;
  onChange: (v: DeviceSize) => void;
}

interface DeviceOption {
  value: DeviceSize;
  label: string;
  icon: React.ReactNode;
}

const options: DeviceOption[] = [
  { value: 'mobile', label: 'Mobile', icon: <Smartphone size={16} /> },
  { value: 'tablet', label: 'Tablet', icon: <Tablet size={16} /> },
  { value: 'desktop', label: 'Desktop', icon: <Monitor size={16} /> },
];

export function DeviceToggle({ value, onChange }: DeviceToggleProps) {
  return (
    <div
      className="inline-flex rounded-md border border-gray-200 bg-gray-100 p-0.5"
      role="group"
      aria-label="Device preview"
    >
      {options.map((opt) => (
        <button
          key={opt.value}
          onClick={() => onChange(opt.value)}
          aria-label={opt.label}
          aria-pressed={value === opt.value}
          className={clsx(
            'flex items-center justify-center rounded px-3 py-1.5 text-sm transition-colors',
            value === opt.value
              ? 'bg-white text-blue-600 shadow-sm'
              : 'text-gray-500 hover:text-gray-700',
          )}
        >
          {opt.icon}
        </button>
      ))}
    </div>
  );
}
