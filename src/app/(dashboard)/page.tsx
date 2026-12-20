import React from 'react';
import Link from 'next/link';
import { listWebsites } from '@/actions/websites';
import { WebsiteCard } from '@/components/dashboard/WebsiteCard';
import { Button } from '@/components/ui/Button';
import { Plus } from 'lucide-react';

// REDESIGN: honours the TopBar search (?q=…) so ⌘K search actually filters
// the website list. Everything else mirrors the original page.
export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  const result = await listWebsites();
  const all = result.success ? (result.data ?? []) : [];
  const needle = q?.trim().toLowerCase();
  const websites = needle
    ? all.filter(
        (s) =>
          s.name.toLowerCase().includes(needle) ||
          (s.siteUrl ?? '').toLowerCase().includes(needle),
      )
    : all;

  return (
    <div className="p-4 sm:p-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Your websites</h1>
          {needle && (
            <p className="mt-1 text-sm text-gray-500">
              {websites.length} result{websites.length === 1 ? '' : 's'} for “{q}” ·{' '}
              <Link href="/" className="font-medium text-indigo-600 hover:text-indigo-700">Clear search</Link>
            </p>
          )}
        </div>
        <Button as={Link} href="/new-website">
          <Plus size={16} />
          New website
        </Button>
      </div>

      {all.length > 0 && (
        <div className="mb-6 grid grid-cols-3 gap-3">
          {[
            { label: 'Total websites', value: all.length },
            { label: 'Live', value: all.filter((s) => s.status === 'LIVE').length },
            { label: 'Drafts', value: all.filter((s) => s.status === 'DRAFT').length },
          ].map((s) => (
            <div key={s.label} className="rounded-xl border border-gray-200 bg-white p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">{s.label}</p>
              <p className="mt-1 text-2xl font-bold text-gray-900">{s.value}</p>
            </div>
          ))}
        </div>
      )}

      {all.length === 0 ? (
        <div className="rounded-lg border border-dashed border-gray-300 p-12 text-center">
          <p className="mb-4 text-gray-500">No websites yet.</p>
          <Button as={Link} href="/new-website">
            <Plus size={16} />
            Create your first website
          </Button>
        </div>
      ) : websites.length === 0 ? (
        <div className="rounded-lg border border-dashed border-gray-300 p-12 text-center">
          <p className="mb-4 text-gray-500">No websites match “{q}”.</p>
          <Button as={Link} href="/">
            Clear search
          </Button>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {websites.map((site) => (
            <WebsiteCard key={site.id} website={site} />
          ))}
        </div>
      )}
    </div>
  );
}
