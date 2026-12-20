'use client';

// ── REDESIGN v3.9: Publishing page that actually works ──────────────────────
// Original bugs: inline server actions discarded every result — Publish
// errors vanished silently (looked like "nothing happens"), and the
// "Preview link" button created a token link but threw the URL away, so the
// link could never be opened or shared. Version "By" showed a raw user ID,
// and unpublish / maintenance / scheduled publishes had no UI at all.
// This version calls the same actions client-side, surfaces every
// success/error, shows the generated preview URL with Copy/Open, and adds
// rollback, unpublish, maintenance mode and scheduled publishes.
import React, { useCallback, useEffect, useState } from 'react';
import { getWebsite } from '@/actions/websites';
import {
  publishWebsite, unpublishWebsite, createPreviewLink, listVersions, rollbackToVersion,
  enableMaintenanceMode, disableMaintenanceMode,
  schedulePublish, listScheduledPublishes, cancelScheduledPublish,
} from '@/actions/publishing';
import { listPages } from '@/actions/pages';
import { listPosts } from '@/actions/blog';
import { parsePositiveSafeInteger } from '@/lib/ids';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { Globe, RotateCcw, Eye, Copy, Check, ExternalLink, CalendarClock, X } from 'lucide-react';

interface PublishingPageProps {
  params: Promise<{ websiteId: string }>;
}

interface VersionRow {
  id: number;
  versionNumber?: number;
  publishedAt?: string | Date | null;
  createdAt?: string | Date | null;
  publishedBy?: number;
  note?: string | null;
}

interface ScheduledRow {
  id: number;
  target: string;
  targetId?: number | null;
  runAt: string | Date;
  status: string;
}

const pickEn = (v: unknown): string =>
  v && typeof v === 'object' ? String((v as Record<string, unknown>).en ?? Object.values(v as Record<string, unknown>)[0] ?? '') : String(v ?? '');

const fmtDate = (v: string | Date | null | undefined): string => {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

export default function PublishingPage({ params }: PublishingPageProps) {
  const [websiteId, setWebsiteId] = useState<number | null>(null);
  const [siteName, setSiteName] = useState('Website');
  const [siteStatus, setSiteStatus] = useState<string | null>(null);
  const [versions, setVersions] = useState<VersionRow[]>([]);
  const [scheduled, setScheduled] = useState<ScheduledRow[]>([]);
  const [pageOptions, setPageOptions] = useState<Array<{ id: number; title: unknown }>>([]);
  const [postOptions, setPostOptions] = useState<Array<{ id: number; title: unknown }>>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewExpires, setPreviewExpires] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Schedule form
  const [runAt, setRunAt] = useState('');
  const [target, setTarget] = useState<'website' | 'page' | 'post'>('website');
  const [targetId, setTargetId] = useState<number | null>(null);

  const load = useCallback(async (wid: number) => {
    setLoading(true);
    const [siteRes, verRes, schedRes, pagesRes, postsRes] = await Promise.all([
      getWebsite(wid).catch(() => null),
      listVersions(wid).catch(() => null),
      listScheduledPublishes(wid).catch(() => null),
      listPages(wid).catch(() => null),
      listPosts(wid, { page: 1, pageSize: 100 }).catch(() => null),
    ]);
    setLoading(false);
    if (siteRes?.success && siteRes.data) {
      const site = siteRes.data as unknown as { name?: string; status?: string };
      if (site.name) setSiteName(site.name);
      setSiteStatus(site.status ?? null);
    } else if (!siteRes?.success) {
      setError(siteRes?.error ?? 'Could not load website status.');
    }
    if (verRes?.success && verRes.data) setVersions(verRes.data as unknown as VersionRow[]);
    if (schedRes?.success && schedRes.data) setScheduled(schedRes.data as unknown as ScheduledRow[]);
    if (pagesRes?.success && pagesRes.data) {
      setPageOptions((pagesRes.data as unknown as Array<{ id: number; title: unknown }>).map((p) => ({ id: p.id, title: p.title })));
    }
    if (postsRes?.success && postsRes.data) {
      setPostOptions((postsRes.data as unknown as Array<{ id: number; title: unknown }>).map((p) => ({ id: p.id, title: p.title })));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    params.then(({ websiteId: raw }) => {
      const wid = parsePositiveSafeInteger(raw);
      setWebsiteId(wid);
      if (wid && !cancelled) void load(wid);
      else if (!wid) { setError('Invalid website.'); setLoading(false); }
    });
    return () => { cancelled = true; };
  }, [params, load]);

  const draftPreviewUrl = websiteId ? `${typeof window !== 'undefined' ? window.location.origin : ''}/api/preview?websiteId=${websiteId}` : '#';

  async function act(key: string, fn: () => Promise<{ success: boolean; error?: string }>, successMsg: string) {
    setBusy(key);
    setError(null);
    setMessage(null);
    try {
      const result = await fn();
      if (result.success) {
        setMessage(successMsg);
        if (websiteId) await load(websiteId);
      } else {
        setError(result.error ?? 'Something went wrong.');
      }
      return result;
    } finally {
      setBusy(null);
    }
  }

  async function handlePublish() {
    if (!websiteId) return;
    await act('publish', () => publishWebsite(websiteId), 'Website published — a new live version is now serving your published site.');
  }

  async function handleUnpublish() {
    if (!websiteId) return;
    if (!window.confirm('Unpublish this website? Visitors will stop seeing the live site until you publish again.')) return;
    await act('unpublish', () => unpublishWebsite(websiteId), 'Website unpublished (back to draft).');
  }

  async function handleMaintenanceToggle() {
    if (!websiteId) return;
    if (siteStatus === 'MAINTENANCE') {
      await act('maintenance', () => disableMaintenanceMode(websiteId), 'Maintenance mode ended.');
    } else {
      if (!window.confirm('Put this website into maintenance mode? Visitors will see a holding page.')) return;
      await act('maintenance', () => enableMaintenanceMode(websiteId), 'Maintenance mode enabled.');
    }
  }

  async function handleCreatePreviewLink() {
    if (!websiteId) return;
    setBusy('preview');
    setError(null);
    setMessage(null);
    setCopied(false);
    try {
      const result = await createPreviewLink(websiteId);
      if (result.success && result.data) {
        const link = result.data as unknown as { token: string; expiresAt?: string | Date };
        setPreviewUrl(`${window.location.origin}/api/preview?websiteId=${websiteId}&token=${link.token}`);
        setPreviewExpires(link.expiresAt ? fmtDate(link.expiresAt) : null);
        setMessage('Preview link created — anyone with this link can view the draft for 7 days, no login needed.');
      } else {
        setError(result.success ? 'Preview link was not created.' : result.error);
      }
    } finally {
      setBusy(null);
    }
  }

  async function handleCopyPreview() {
    if (!previewUrl) return;
    try {
      await navigator.clipboard.writeText(previewUrl);
      setCopied(true);
    } catch {
      setError('Could not copy automatically — select the link text and copy manually.');
    }
  }

  async function handleRollback(version: VersionRow) {
    if (!websiteId) return;
    if (!window.confirm(`Roll back to version ${version.versionNumber ?? ''}? It will be re-published as a new version.`)) return;
    await act('rollback-' + version.id, () => rollbackToVersion(websiteId, version.id), 'Rolled back — the older version is live again as a new version.');
  }

  async function handleSchedule() {
    if (!websiteId) return;
    if (!runAt) { setError('Pick a date and time for the scheduled publish.'); return; }
    if (target !== 'website' && !targetId) { setError('Choose which page/post to schedule.'); return; }
    const when = new Date(runAt);
    if (Number.isNaN(when.getTime())) { setError('Invalid date/time.'); return; }
    const result = await act('schedule', () => schedulePublish(websiteId, when, target, target !== 'website' && targetId ? targetId : undefined), 'Scheduled publish saved.');
    if (result?.success) { setRunAt(''); setTargetId(null); }
  }

  async function handleCancelSchedule(id: number) {
    await act('cancel-' + id, () => cancelScheduledPublish(id), 'Scheduled publish cancelled.');
  }

  const targetLabel = (row: ScheduledRow): string => {
    if (row.target === 'page') return 'Page: ' + (pickEn(pageOptions.find((p) => p.id === row.targetId)?.title) || `#${row.targetId ?? ''}`);
    if (row.target === 'post') return 'Post: ' + (pickEn(postOptions.find((p) => p.id === row.targetId)?.title) || `#${row.targetId ?? ''}`);
    return 'Whole website';
  };

  return (
    <div className="p-8">
      <h1 className="mb-6 text-2xl font-bold text-gray-900">Publishing</h1>

      {message && (
        <div className="mb-4 flex items-start justify-between gap-3 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
          <span>{message}</span>
          <button type="button" onClick={() => setMessage(null)} aria-label="Dismiss" className="text-green-600 hover:text-green-800"><X size={16} /></button>
        </div>
      )}
      {error && (
        <div className="mb-4 flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss" className="text-red-500 hover:text-red-700"><X size={16} /></button>
        </div>
      )}

      {/* Status card */}
      <div className="mb-6 rounded-lg border border-gray-200 bg-white p-6">
        <div className="flex flex-wrap items-center gap-4">
          <div className="min-w-48 flex-1">
            <p className="mb-1 text-sm text-gray-500">{siteName} — current status</p>
            {siteStatus ? <StatusBadge status={siteStatus} /> : <span className="text-gray-400">{loading ? 'Loading…' : 'Unknown'}</span>}
            {versions.length > 0 && (
              <p className="mt-2 text-xs text-gray-400">
                Latest live version: v{versions[0].versionNumber ?? versions.length} · {fmtDate(versions[0].publishedAt ?? versions[0].createdAt)}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button loading={busy === 'publish'} onClick={() => void handlePublish()}>
              <Globe size={15} /> Publish now
            </Button>
            {siteStatus === 'LIVE' && (
              <Button variant="secondary" loading={busy === 'unpublish'} onClick={() => void handleUnpublish()}>
                Unpublish
              </Button>
            )}
            {siteStatus !== 'ARCHIVED' && (
              <Button variant="secondary" loading={busy === 'maintenance'} onClick={() => void handleMaintenanceToggle()}>
                {siteStatus === 'MAINTENANCE' ? 'End maintenance' : 'Maintenance mode'}
              </Button>
            )}
          </div>
        </div>

        <div className="mt-5 border-t border-gray-100 pt-4">
          <p className="mb-2 text-sm font-medium text-gray-700">Draft preview</p>
          <p className="mb-3 text-sm text-gray-500">
            “Open draft preview” works while you are signed in. “Create preview link” makes a shareable
            link (valid 7 days, no login needed) — this is also what the editor’s preview shows.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" as="a" href={draftPreviewUrl} target="_blank" rel="noreferrer">
              <Eye size={15} /> Open draft preview
            </Button>
            <Button variant="secondary" size="sm" loading={busy === 'preview'} onClick={() => void handleCreatePreviewLink()}>
              <Eye size={15} /> Create preview link
            </Button>
          </div>
          {previewUrl && (
            <div className="mt-3 rounded-md border border-blue-200 bg-blue-50 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  readOnly
                  value={previewUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="h-9 min-w-64 flex-1 rounded-md border border-blue-200 bg-white px-3 text-sm text-gray-800"
                />
                <Button size="sm" variant="secondary" onClick={() => void handleCopyPreview()}>
                  {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? 'Copied' : 'Copy link'}
                </Button>
                <Button size="sm" as="a" href={previewUrl} target="_blank" rel="noreferrer">
                  <ExternalLink size={15} /> Open
                </Button>
              </div>
              {previewExpires && <p className="mt-2 text-xs text-blue-700">Expires {previewExpires}. Create a new link after that.</p>}
            </div>
          )}
        </div>
      </div>

      {/* Scheduled publishes */}
      <section className="mb-6">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-gray-500">
          <CalendarClock size={16} /> Scheduled publishes
        </h2>
        <div className="rounded-lg border border-gray-200 bg-white p-5">
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium text-gray-700">Publish at</label>
              <input
                type="datetime-local"
                value={runAt}
                onChange={(e) => setRunAt(e.target.value)}
                className="h-10 rounded-md border border-gray-300 px-3 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium text-gray-700">What</label>
              <select
                value={target}
                onChange={(e) => { setTarget(e.target.value as 'website' | 'page' | 'post'); setTargetId(null); }}
                className="h-10 rounded-md border border-gray-300 px-3 text-sm"
              >
                <option value="website">Whole website</option>
                <option value="page">One page</option>
                <option value="post">One post</option>
              </select>
            </div>
            {target !== 'website' && (
              <div className="flex flex-col gap-1">
                <label className="text-sm font-medium text-gray-700">{target === 'page' ? 'Page' : 'Post'}</label>
                <select
                  value={targetId ?? ''}
                  onChange={(e) => setTargetId(e.target.value === '' ? null : Number(e.target.value))}
                  className="h-10 rounded-md border border-gray-300 px-3 text-sm"
                >
                  <option value="">Choose…</option>
                  {(target === 'page' ? pageOptions : postOptions).map((o) => (
                    <option key={o.id} value={o.id}>{pickEn(o.title) || '(untitled)'}</option>
                  ))}
                </select>
              </div>
            )}
            <Button loading={busy === 'schedule'} onClick={() => void handleSchedule()}>Schedule</Button>
          </div>
          {scheduled.length > 0 && (
            <ul className="mt-4 divide-y divide-gray-100 text-sm">
              {scheduled.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center gap-3 py-2">
                  <span className="font-medium text-gray-800">{fmtDate(row.runAt)}</span>
                  <span className="text-gray-500">{targetLabel(row)}</span>
                  <StatusBadge status={row.status} />
                  {row.status === 'PENDING' && (
                    <Button size="sm" variant="ghost" className="ml-auto text-red-500" loading={busy === 'cancel-' + row.id} onClick={() => void handleCancelSchedule(row.id)}>
                      Cancel
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-gray-400">
            Due schedules run automatically via the built-in cron endpoint (/api/cron/publishes) when your server calls it.
          </p>
        </div>
      </section>

      {/* Version history */}
      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-gray-500">Version history</h2>
        <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">
                <th className="px-4 py-3">Version</th>
                <th className="px-4 py-3">Published</th>
                <th className="px-4 py-3">By</th>
                <th className="px-4 py-3">Note</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={5} className="py-8 text-center text-gray-400">Loading versions…</td></tr>
              ) : versions.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-gray-400">
                    No published versions yet. Click “Publish now” above to put this website live.
                  </td>
                </tr>
              ) : (
                versions.map((v, i) => (
                  <tr key={v.id} className="border-b border-gray-100 hover:bg-gray-50">
                    <td className="px-4 py-3 font-medium text-gray-900">
                      v{v.versionNumber ?? versions.length - i}
                      {i === 0 && <span className="ml-2 rounded bg-green-100 px-1.5 py-0.5 text-xs font-medium text-green-700">live</span>}
                    </td>
                    <td className="px-4 py-3 text-gray-500">{fmtDate(v.publishedAt ?? v.createdAt)}</td>
                    <td className="px-4 py-3 text-gray-500">{v.publishedBy != null ? `User #${v.publishedBy}` : '—'}</td>
                    <td className="px-4 py-3 text-gray-500">{v.note || '—'}</td>
                    <td className="px-4 py-3">
                      <Button size="sm" variant="ghost" loading={busy === 'rollback-' + v.id} onClick={() => void handleRollback(v)}>
                        <RotateCcw size={14} /> Rollback
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-gray-400">
          Publishing saves a live snapshot served by your external frontend / headless API. The last 10 versions can be rolled back.
        </p>
      </section>
    </div>
  );
}
