'use client';

import React from 'react';
import Link from 'next/link';
import { formatDistanceToNow } from 'date-fns';
import { PenSquare, Settings, Archive } from 'lucide-react';
import { StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';

export interface WebsiteCardWebsite {
  id: number;
  name: string;
  status: string;
  updatedAt: Date;
  template?: { name: string } | null;
}

export interface WebsiteCardProps {
  website: WebsiteCardWebsite;
  onArchive?: (id: number) => void;
}

export function WebsiteCard({ website, onArchive }: WebsiteCardProps) {
  const { id, name, status, updatedAt, template } = website;
  const timeAgo = formatDistanceToNow(updatedAt, { addSuffix: true });

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
      {/* Header row */}
      <div className="mb-3 flex items-start justify-between gap-2">
        <h3 className="truncate text-base font-semibold text-gray-900">{name}</h3>
        <StatusBadge status={status} />
      </div>

      {/* Meta */}
      <dl className="mb-4 space-y-1 text-sm text-gray-500">
        <div className="flex gap-1">
          <dt>Template:</dt>
          <dd className="text-gray-700">{template?.name ?? 'None'}</dd>
        </div>
        <div className="flex gap-1">
          <dt>Updated:</dt>
          <dd className="text-gray-700">{timeAgo}</dd>
        </div>
      </dl>

      {/* v7.2 quick module links (additive navigation) */}
      <div className="mb-4 flex flex-wrap gap-x-3 gap-y-1 border-t border-gray-100 pt-3 text-[13px] font-medium text-indigo-600">
        <Link href={`/${id}/pages`} className="hover:underline">Pages</Link>
        <Link href={`/${id}/blog`} className="hover:underline">Blog</Link>
        <Link href={`/${id}/media`} className="hover:underline">Media</Link>
        <Link href={`/${id}/forms`} className="hover:underline">Forms</Link>
        <Link href={`/${id}/theme`} className="hover:underline">Theme</Link>
        <Link href={`/${id}/publishing`} className="hover:underline">Publish</Link>
      </div>

      {/* Actions */}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" as={Link} href={`/${id}/editor`}>
          <PenSquare size={14} />
          Edit
        </Button>
        <Button size="sm" variant="secondary" as={Link} href={`/${id}/settings`}>
          <Settings size={14} />
          Settings
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => onArchive?.(id)}
          className="text-gray-500"
        >
          <Archive size={14} />
          Archive
        </Button>
      </div>
    </div>
  );
}
