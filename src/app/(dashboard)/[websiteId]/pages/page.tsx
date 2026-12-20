'use client';

// ── REDESIGN v3.7: Pages list with WORKING create/delete ────────────────────
// The original page was a server component whose "New page" button had no
// handler at all (and errors from listPages were swallowed as an empty
// list), so adding a page did nothing. This version loads pages client-side,
// opens a create form (title / optional slug / parent / home / show-in-menu /
// add-to-header-menu), calls createPage, and wires up duplicate + delete
// (deletePage). Server errors (e.g. plan page limit) are shown to the user.
import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { listPages, createPage, deletePage, duplicatePage } from '@/actions/pages';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { Input } from '@/components/ui/Input';
import { Plus, PenSquare, Trash2, Copy, X } from 'lucide-react';
import { parsePositiveSafeInteger } from '@/lib/ids';

interface PagesPageProps {
  params: Promise<{ websiteId: string }>;
}

interface PageRow {
  id: number;
  title: unknown;
  slug: unknown;
  status?: string;
  isHome?: boolean;
  isNotFound?: boolean;
  parentPageId?: number | null;
}

const pickEn = (v: unknown): string =>
  v && typeof v === 'object' ? String((v as Record<string, unknown>).en ?? Object.values(v as Record<string, unknown>)[0] ?? '') : String(v ?? '');

export default function PagesPage({ params }: PagesPageProps) {
  const router = useRouter();
  const [websiteId, setWebsiteId] = useState<number | null>(null);
  const [pages, setPages] = useState<PageRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [busy, setBusy] = useState(false);

  // Create form state
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [parentPageId, setParentPageId] = useState<number | null>(null);
  const [isHome, setIsHome] = useState(false);
  const [showInMenu, setShowInMenu] = useState(true);
  const [addToHeaderMenu, setAddToHeaderMenu] = useState(false);

  const load = useCallback(async (wid: number) => {
    setLoading(true);
    const result = await listPages(wid).catch(() => null);
    setLoading(false);
    if (!result?.success) {
      setError(result?.error ?? 'Could not load pages.');
      setPages([]);
      return;
    }
    setError(null);
    setPages((result.data ?? []) as unknown as PageRow[]);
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

  async function handleCreate() {
    if (!websiteId) return;
    if (!title.trim()) { setError('Page title is required.'); return; }
    setBusy(true);
    setError(null);
    try {
      const result = await createPage(websiteId, {
        title: { en: title.trim() },
        ...(slug.trim() ? { slug: { en: slug.trim() } } : {}),
        parentPageId,
        isHome,
        showInMenu,
        addToHeaderMenu,
      });
      if (result.success && result.data) {
        setShowCreate(false);
        setTitle(''); setSlug(''); setParentPageId(null); setIsHome(false); setShowInMenu(true); setAddToHeaderMenu(false);
        await load(websiteId);
        router.push(`/${websiteId}/editor/${result.data.id}`);
      } else {
        setError(result.success ? 'Page was not created.' : result.error);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(page: PageRow) {
    if (!websiteId) return;
    if (!window.confirm(`Delete page "${pickEn(page.title)}"? Its sections are permanently removed. This cannot be undone.`)) return;
    setBusy(true);
    setError(null);
    try {
      const result = await deletePage(page.id);
      if (result.success) await load(websiteId);
      else setError(result.error);
    } finally {
      setBusy(false);
    }
  }

  async function handleDuplicate(page: PageRow) {
    if (!websiteId) return;
    setBusy(true);
    setError(null);
    try {
      const result = await duplicatePage(page.id);
      if (result.success) await load(websiteId);
      else setError(result.error);
    } finally {
      setBusy(false);
    }
  }

  const roots = pages.filter((p) => !p.parentPageId);
  const childrenOf = (parentId: number) => pages.filter((p) => p.parentPageId === parentId);

  function renderPage(page: PageRow, depth = 0) {
    return (
      <React.Fragment key={page.id}>
        <tr className="border-b border-gray-100 hover:bg-gray-50">
          <td className="py-3 pr-4" style={{ paddingLeft: `${1 + depth * 1.5}rem` }}>
            <span className="font-medium text-gray-900">{pickEn(page.title) || '(untitled)'}</span>
            {page.isHome && <span className="ml-2 rounded bg-blue-100 px-1.5 py-0.5 text-xs text-blue-700">Home</span>}
            {page.isNotFound && <span className="ml-2 rounded bg-gray-200 px-1.5 py-0.5 text-xs text-gray-600">404 page</span>}
          </td>
          <td className="py-3 pr-4 text-sm text-gray-500">/{pickEn(page.slug)}</td>
          <td className="py-3 pr-4"><StatusBadge status={page.status ?? 'DRAFT'} /></td>
          <td className="py-3">
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" as={Link} href={`/${websiteId}/editor/${page.id}`}>
                <PenSquare size={14} /> Edit
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void handleDuplicate(page)} title="Duplicate page">
                <Copy size={14} />
              </Button>
              {!page.isNotFound && (
                <Button size="sm" variant="ghost" className="text-red-500" disabled={busy} onClick={() => void handleDelete(page)} title="Delete page">
                  <Trash2 size={14} />
                </Button>
              )}
            </div>
          </td>
        </tr>
        {childrenOf(page.id).map((child) => renderPage(child, depth + 1))}
      </React.Fragment>
    );
  }

  const checkboxRow = (label: string, checked: boolean, onChange: (v: boolean) => void, hint?: string) => (
    <label className="flex cursor-pointer items-start gap-2 text-sm text-gray-700">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 rounded text-blue-600" />
      <span>{label}{hint ? <span className="block text-xs text-gray-400">{hint}</span> : null}</span>
    </label>
  );

  return (
    <div className="p-8">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900">Pages</h1>
        <Button onClick={() => { setShowCreate(true); setError(null); }}>
          <Plus size={16} /> New page
        </Button>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      {showCreate && (
        <div className="mb-6 rounded-lg border border-gray-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-semibold text-gray-900">Create page</h2>
            <button type="button" className="text-gray-400 hover:text-gray-600" onClick={() => setShowCreate(false)} aria-label="Close">
              <X size={18} />
            </button>
          </div>
          <div className="grid max-w-2xl gap-4">
            <Input label="Title *" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. About us" />
            <Input label="Slug (optional)" value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="Leave blank — generated from the title" />
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium text-gray-700">Parent page</label>
              <select
                value={parentPageId ?? ''}
                onChange={(e) => setParentPageId(e.target.value === '' ? null : Number(e.target.value))}
                className="h-10 w-full rounded-md border border-gray-300 px-3 text-sm"
              >
                <option value="">None (top level)</option>
                {pages.filter((p) => !p.isNotFound).map((p) => (
                  <option key={p.id} value={p.id}>{pickEn(p.title) || '(untitled)'}</option>
                ))}
              </select>
            </div>
            {checkboxRow('Set as home page', isHome, setIsHome, 'Replaces the current home page.')}
            {checkboxRow('Show in navigation menus', showInMenu, setShowInMenu)}
            {checkboxRow('Add to header menu now', addToHeaderMenu, setAddToHeaderMenu, 'Adds this page to the Header menu in Navigation.')}
          </div>
          <div className="mt-5 flex gap-2">
            <Button loading={busy} onClick={() => void handleCreate()}>Create page</Button>
            <Button variant="secondary" onClick={() => setShowCreate(false)}>Cancel</Button>
          </div>
          <p className="mt-3 text-xs text-gray-400">After creating, you will be taken straight into the editor to add sections.</p>
        </div>
      )}

      <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">
              <th className="px-4 py-3">Title</th>
              <th className="px-4 py-3">Slug</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={4} className="py-8 text-center text-gray-400">Loading pages…</td></tr>
            ) : roots.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-8 text-center text-gray-400">
                  No pages yet. Click “New page” above to create your first page.
                </td>
              </tr>
            ) : (
              roots.map((page) => renderPage(page))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
