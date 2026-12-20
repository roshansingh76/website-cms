'use client';

// ── REDESIGN v3.7: Blog post editor with WORKING create mode ────────────────
// Original bugs: (1) /blog/new parsed to no postId → the page loaded a blank
// "Edit post" form whose Save silently did nothing (no create mode, and
// categories/tags/media only loaded after a successful getPost);
// (2) featured-image dropdown filtered fileType.startsWith('image/') while
// stored values are IMAGE/SVG → always empty; (3) no Publish / Delete /
// status anywhere, so posts could never go live from the UI; (4) there was
// no way to create categories/tags anywhere in the app.
// This version: create + update, always-loaded side data, fixed image
// filter, Publish/Delete, status display, inline category/tag creation.
import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { parsePositiveSafeInteger } from '@/lib/ids';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { createPost, updatePost, getPost, publishPost, deletePost, listCategories, listTags, createCategory, createTag } from '@/actions/blog';
import { listMediaAssets } from '@/actions/media';
import { ArrowLeft, Rocket, Trash2 } from 'lucide-react';

interface PostEditorPageProps {
  params: Promise<{ websiteId: string; postId: string }>;
}

export default function PostEditorPage({ params }: PostEditorPageProps) {
  const router = useRouter();
  const [isNew, setIsNew] = useState(false);
  const [postId, setPostId] = useState<number | null>(null);
  const [websiteId, setWebsiteId] = useState<number | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [excerpt, setExcerpt] = useState('');
  const [body, setBody] = useState('');
  const [metaTitle, setMetaTitle] = useState('');
  const [metaDescription, setMetaDescription] = useState('');
  const [loading, setLoading] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [categories, setCategories] = useState<Array<{ id: number; name: unknown }>>([]);
  const [tags, setTags] = useState<Array<{ id: number; name: unknown }>>([]);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<number[]>([]);
  const [selectedTagIds, setSelectedTagIds] = useState<number[]>([]);
  const [mediaAssets, setMediaAssets] = useState<Array<{ id: number; fileUrl: string; fileType: string }>>([]);
  const [featuredImageId, setFeaturedImageId] = useState<number | null>(null);
  const [newCategory, setNewCategory] = useState('');
  const [newTag, setNewTag] = useState('');
  const [addingTaxonomy, setAddingTaxonomy] = useState(false);

  useEffect(() => {
    params.then(async ({ websiteId: wId, postId: pId }) => {
      const wid = parsePositiveSafeInteger(wId);
      const pid = parsePositiveSafeInteger(pId);
      setWebsiteId(wid);
      setIsNew(pId === 'new' || !pid);
      setPostId(pid);

      // Side data ALWAYS loads (original only loaded it after getPost).
      if (wid) {
        const [cats, tagList, media] = await Promise.all([
          listCategories(wid).catch(() => null),
          listTags(wid).catch(() => null),
          listMediaAssets(wid).catch(() => null),
        ]);
        if (cats?.success && cats.data) setCategories(cats.data as unknown as Array<{ id: number; name: unknown }>);
        if (tagList?.success && tagList.data) setTags(tagList.data as unknown as Array<{ id: number; name: unknown }>);
        if (media?.success && media.data) {
          // v3.7: stored fileType values are IMAGE/SVG/PDF (not "image/...").
          setMediaAssets(
            (media.data as unknown as Array<{ id: number; fileUrl: string; fileType: string }>).filter(
              (m) => m.fileType === 'IMAGE' || m.fileType === 'SVG' || m.fileType.startsWith('image/'),
            ),
          );
        }
      }

      if (!pid) return; // create mode: blank form, Save will createPost.
      const result = await getPost(pid).catch(() => null);
      if (!result?.success || !result.data) {
        setError(result && !result.success ? result.error : 'Post not loaded.');
        return;
      }
      const post = result.data as unknown as {
        title: unknown; slug: unknown; excerpt: unknown; body: unknown;
        seoTitle: unknown; seoDescription: unknown;
        status?: string; featuredImageId: number | null;
        categories?: Array<{ category: { id: number } }>;
        tags?: Array<{ tag: { id: number } }>;
      };
      const pickEn = (v: unknown) =>
        v && typeof v === 'object' ? String((v as Record<string, unknown>).en ?? '') : typeof v === 'string' ? v : '';
      setTitle(pickEn(post.title));
      setSlug(pickEn(post.slug));
      setExcerpt(pickEn(post.excerpt));
      setBody(pickEn(post.body));
      setMetaTitle(pickEn(post.seoTitle));
      setMetaDescription(pickEn(post.seoDescription));
      setStatus(post.status ?? null);
      setFeaturedImageId(post.featuredImageId ?? null);
      setSelectedCategoryIds((post.categories ?? []).map((c) => c.category.id));
      setSelectedTagIds((post.tags ?? []).map((t) => t.tag.id));
    });
  }, [params]);

  const nameEn = (v: unknown) =>
    v && typeof v === 'object' ? String((v as Record<string, unknown>).en ?? '') : String(v ?? '');
  const featuredAsset = mediaAssets.find((m) => m.id === featuredImageId);

  function toggleId(list: number[], id: number): number[] {
    return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  }

  async function handleAddCategory() {
    if (!websiteId || !newCategory.trim()) return;
    setAddingTaxonomy(true);
    setError(null);
    try {
      const result = await createCategory(websiteId, { name: { en: newCategory.trim() } });
      if (result.success && result.data) {
        const created = result.data as unknown as { id: number; name: unknown };
        setCategories((prev) => [...prev, created]);
        setSelectedCategoryIds((prev) => (prev.includes(created.id) ? prev : [...prev, created.id]));
        setNewCategory('');
      } else {
        setError(!result.success ? result.error : 'Category could not be created.');
      }
    } finally {
      setAddingTaxonomy(false);
    }
  }

  async function handleAddTag() {
    if (!websiteId || !newTag.trim()) return;
    setAddingTaxonomy(true);
    setError(null);
    try {
      const result = await createTag(websiteId, { name: { en: newTag.trim() } });
      if (result.success && result.data) {
        const created = result.data as unknown as { id: number; name: unknown };
        setTags((prev) => [...prev, created]);
        setSelectedTagIds((prev) => (prev.includes(created.id) ? prev : [...prev, created.id]));
        setNewTag('');
      } else {
        setError(!result.success ? result.error : 'Tag could not be created.');
      }
    } finally {
      setAddingTaxonomy(false);
    }
  }

  async function handleSave() {
    if (!title.trim()) { setError('Title is required.'); return; }
    setLoading(true);
    setSaved(false);
    setError(null);
    const input = {
      title: { en: title.trim() },
      slug: { en: slug.trim() },
      excerpt: { en: excerpt },
      body: { en: body },
      seoTitle: { en: metaTitle },
      seoDescription: { en: metaDescription },
      categoryIds: selectedCategoryIds,
      tagIds: selectedTagIds,
      featuredImageId,
    };
    try {
      if (isNew || !postId) {
        if (!websiteId) { setError('Invalid website.'); return; }
        const result = await createPost(websiteId, input);
        if (result.success && result.data) {
          const created = result.data as unknown as { id: number; status?: string };
          setSaved(true);
          setIsNew(false);
          setPostId(created.id);
          setStatus(created.status ?? 'DRAFT');
          if (websiteId) router.replace(`/${websiteId}/blog/${created.id}`);
        } else {
          setError(result.success ? 'Post was not created.' : result.error);
        }
      } else {
        const result = await updatePost(postId, input);
        if (result.success) setSaved(true);
        else setError(result.error);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handlePublish() {
    if (!postId) return;
    setLoading(true);
    setError(null);
    setSaved(false);
    try {
      const result = await publishPost(postId);
      if (result.success && result.data) {
        setStatus((result.data as unknown as { status?: string }).status ?? 'PUBLISHED');
        setSaved(true);
      } else {
        setError(result.success ? 'Post was not published.' : result.error);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete() {
    if (!postId || !websiteId) return;
    if (!window.confirm('Delete this post permanently? This cannot be undone.')) return;
    setLoading(true);
    setError(null);
    try {
      const result = await deletePost(postId);
      if (result.success) router.push(`/${websiteId}/blog`);
      else setError(result.error);
    } finally {
      setLoading(false);
    }
  }

  const taxonomyAdder = (
    label: string,
    value: string,
    onChange: (v: string) => void,
    onAdd: () => void,
    placeholder: string,
  ) => (
    <div className="mb-3 mt-1 flex gap-1">
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void onAdd(); } }}
        placeholder={placeholder}
        className="h-8 min-w-0 flex-1 rounded-md border border-gray-300 px-2 text-sm"
      />
      <Button size="sm" variant="secondary" disabled={addingTaxonomy || !value.trim()} onClick={() => void onAdd()}>
        Add {label}
      </Button>
    </div>
  );

  return (
    <div className="p-8">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <Link href={websiteId ? `/${websiteId}/blog` : '#'} className="mb-1 flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800">
            <ArrowLeft size={14} /> All posts
          </Link>
          <h1 className="flex items-center gap-3 text-2xl font-bold text-gray-900">
            {isNew ? 'New post' : 'Edit post'}
            {status && <StatusBadge status={status} />}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          {saved && <span className="text-sm text-green-600">Saved</span>}
          {!isNew && status !== 'PUBLISHED' && (
            <Button variant="secondary" loading={loading} onClick={() => void handlePublish()}>
              <Rocket size={16} /> Publish
            </Button>
          )}
          <Button loading={loading} onClick={() => void handleSave()}>
            {isNew ? 'Create post' : 'Save'}
          </Button>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}
      {!isNew && status !== 'PUBLISHED' && (
        <p className="mb-4 text-sm text-amber-700">
          This post is a <b>draft</b> — it will not appear in Blog Listing sections or on the published site until you click Publish.
        </p>
      )}

      <div className="grid gap-8 lg:grid-cols-3">
        {/* Main content */}
        <div className="space-y-5 lg:col-span-2">
          <Input label="Title *" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. 10 tips for better SEO" />
          <Input label="Slug (optional)" value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="Leave blank — generated from the title" />

          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-gray-700">Excerpt</label>
            <textarea
              value={excerpt}
              onChange={(e) => setExcerpt(e.target.value)}
              rows={2}
              placeholder="Short summary shown in blog listings"
              className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-gray-700">Body</label>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={16}
              placeholder="Write your post content here…"
              className="w-full rounded-md border border-gray-300 px-3 py-2 font-mono text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {!isNew && (
            <div className="border-t border-red-100 pt-4">
              <Button variant="destructive" loading={loading} onClick={() => void handleDelete()}>
                <Trash2 size={16} /> Delete post
              </Button>
            </div>
          )}
        </div>

        {/* Sidebar */}
        <div className="space-y-5">
          <section className="rounded-lg border border-gray-200 bg-white p-4">
            <h2 className="mb-3 text-sm font-semibold text-gray-900">Categories &amp; tags</h2>
            <p className="mb-1 text-xs font-medium uppercase tracking-wider text-gray-400">Categories</p>
            {categories.length === 0 ? (
              <p className="mb-1 text-sm text-gray-400">No categories yet — add your first one below.</p>
            ) : (
              <div className="space-y-1">
                {categories.map((c) => (
                  <label key={c.id} className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={selectedCategoryIds.includes(c.id)}
                      onChange={() => setSelectedCategoryIds((prev) => toggleId(prev, c.id))}
                      className="h-4 w-4 rounded text-blue-600"
                    />
                    {nameEn(c.name)}
                  </label>
                ))}
              </div>
            )}
            {taxonomyAdder('category', newCategory, setNewCategory, handleAddCategory, 'New category name')}

            <p className="mb-1 mt-4 text-xs font-medium uppercase tracking-wider text-gray-400">Tags</p>
            {tags.length === 0 ? (
              <p className="mb-1 text-sm text-gray-400">No tags yet.</p>
            ) : (
              <div className="space-y-1">
                {tags.map((t) => (
                  <label key={t.id} className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={selectedTagIds.includes(t.id)}
                      onChange={() => setSelectedTagIds((prev) => toggleId(prev, t.id))}
                      className="h-4 w-4 rounded text-blue-600"
                    />
                    {nameEn(t.name)}
                  </label>
                ))}
              </div>
            )}
            {taxonomyAdder('tag', newTag, setNewTag, handleAddTag, 'New tag name')}
          </section>

          <section className="rounded-lg border border-gray-200 bg-white p-4">
            <h2 className="mb-3 text-sm font-semibold text-gray-900">Featured image</h2>
            {featuredAsset ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={featuredAsset.fileUrl} alt="" className="mb-3 h-28 w-full rounded-md object-cover" />
            ) : (
              <div className="mb-3 flex h-24 items-center justify-center rounded-md border-2 border-dashed border-gray-300 text-sm text-gray-400">
                No featured image
              </div>
            )}
            <select
              value={featuredImageId ?? ''}
              onChange={(e) => setFeaturedImageId(e.target.value === '' ? null : Number(e.target.value))}
              className="h-10 w-full rounded-md border border-gray-300 px-3 text-sm"
            >
              <option value="">None</option>
              {mediaAssets.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.fileUrl.split('/').pop() ?? `Media #${m.id}`}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-gray-400">
              From this website&apos;s media library — upload images on the Media page first.
            </p>
          </section>

          <section className="rounded-lg border border-gray-200 bg-white p-4">
            <h2 className="mb-3 text-sm font-semibold text-gray-900">SEO</h2>
            <div className="space-y-3">
              <Input
                label="Meta title"
                value={metaTitle}
                onChange={(e) => setMetaTitle(e.target.value)}
              />
              <div className="flex flex-col gap-1">
                <label className="text-sm font-medium text-gray-700">Meta description</label>
                <textarea
                  value={metaDescription}
                  onChange={(e) => setMetaDescription(e.target.value)}
                  rows={3}
                  className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
