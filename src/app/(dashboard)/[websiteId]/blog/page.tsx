'use client';

// ── REDESIGN v3.7: Blog list with working actions ───────────────────────────
// Original: server component that swallowed load errors as "No posts yet.",
// showed the raw author user ID number, and offered no publish/delete.
// This version loads client-side, surfaces errors, shows author/category
// names, and wires Publish (publishPost) + Delete (deletePost) + Edit.
import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { listPosts, publishPost, deletePost } from '@/actions/blog';
import { parsePositiveSafeInteger } from '@/lib/ids';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { Plus, PenSquare, Trash2, Rocket } from 'lucide-react';

interface BlogPageProps {
  params: Promise<{ websiteId: string }>;
}

interface PostRow {
  id: number;
  title: unknown;
  slug?: unknown;
  status?: string;
  authorUserId?: number | null;
  author?: { id: number; name: string } | null;
  publishedAt?: string | Date | null;
  categories?: Array<{ categoryId?: number; category?: { id: number; name: unknown } }>;
}

const pickEn = (v: unknown): string =>
  v && typeof v === 'object' ? String((v as Record<string, unknown>).en ?? Object.values(v as Record<string, unknown>)[0] ?? '') : String(v ?? '');

const fmtDate = (v: string | Date | null | undefined): string => {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

export default function BlogPage({ params }: BlogPageProps) {
  const [websiteId, setWebsiteId] = useState<number | null>(null);
  const [posts, setPosts] = useState<PostRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async (wid: number) => {
    setLoading(true);
    const result = await listPosts(wid, { page: 1, pageSize: 100 }).catch(() => null);
    setLoading(false);
    if (!result?.success) {
      setError(result?.error ?? 'Could not load blog posts.');
      setPosts([]);
      return;
    }
    setError(null);
    setPosts((result.data ?? []) as unknown as PostRow[]);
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

  async function handlePublish(post: PostRow) {
    setBusyId(post.id);
    setError(null);
    try {
      const result = await publishPost(post.id);
      if (result.success) {
        if (websiteId) await load(websiteId);
      } else {
        setError(result.error);
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(post: PostRow) {
    if (!window.confirm(`Delete post "${pickEn(post.title)}"? This cannot be undone.`)) return;
    setBusyId(post.id);
    setError(null);
    try {
      const result = await deletePost(post.id);
      if (result.success) {
        if (websiteId) await load(websiteId);
      } else {
        setError(result.error);
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="p-8">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900">Blog posts</h1>
        <Button as={Link} href={`/${websiteId}/blog/new`}>
          <Plus size={16} /> New post
        </Button>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50 text-left text-xs font-semibold uppercase tracking-wider text-gray-500">
              <th className="px-4 py-3">Title</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Categories</th>
              <th className="px-4 py-3">Author</th>
              <th className="px-4 py-3">Published</th>
              <th className="px-4 py-3">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={6} className="py-8 text-center text-gray-400">Loading posts…</td></tr>
            ) : posts.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-gray-400">
                  No posts yet. Click “New post” above, write your article, then Publish it so it appears in blog listings.
                </td>
              </tr>
            ) : (
              posts.map((post) => {
                const cats = (post.categories ?? [])
                  .map((c) => pickEn(c.category?.name))
                  .filter(Boolean)
                  .join(', ');
                const isPub = post.status === 'PUBLISHED';
                return (
                  <tr key={post.id} className="border-b border-gray-100 hover:bg-gray-50">
                    <td className="px-4 py-3 font-medium text-gray-900">
                      {pickEn(post.title) || '(untitled)'}
                      {post.slug ? <span className="block text-xs font-normal text-gray-400">/{pickEn(post.slug)}</span> : null}
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={post.status ?? 'DRAFT'} /></td>
                    <td className="px-4 py-3 text-gray-500">{cats || '—'}</td>
                    <td className="px-4 py-3 text-gray-500">{post.author?.name ?? '—'}</td>
                    <td className="px-4 py-3 text-gray-500">{fmtDate(post.publishedAt)}</td>
                    <td className="px-4 py-3">
                      <div className="flex gap-2">
                        <Button size="sm" variant="ghost" as={Link} href={`/${websiteId}/blog/${post.id}`}>
                          <PenSquare size={14} /> Edit
                        </Button>
                        {!isPub && (
                          <Button size="sm" variant="ghost" disabled={busyId === post.id} onClick={() => void handlePublish(post)} title="Publish this post">
                            <Rocket size={14} /> Publish
                          </Button>
                        )}
                        <Button size="sm" variant="ghost" className="text-red-500" disabled={busyId === post.id} onClick={() => void handleDelete(post)} title="Delete post">
                          <Trash2 size={14} />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-gray-400">
        Only Published posts appear in Blog Listing sections and on the published site. Drafts stay visible here and in the editor preview.
      </p>
    </div>
  );
}
