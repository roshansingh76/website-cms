import { apiHandler, preflight, presentPostSummary } from '@/lib/headless';
import { parsePositiveSafeInteger } from '@/lib/ids';

export const dynamic = 'force-dynamic';
export const OPTIONS = preflight;

/** GET /api/v1/posts?lang=&category=<id|slug>&tag=<id|slug>&page=1&pageSize=10 (F9.2) */
export const GET = apiHandler(async (ctx) => {
  const s = ctx.snapshot;
  const q = ctx.req.nextUrl.searchParams;
  const match = (list: { id: number; slug: Record<string, string> }[], key: string | null) => {
    if (!key) return null;
    const numericId = parsePositiveSafeInteger(key);
    return list.find((x) => (numericId !== null && x.id === numericId) || Object.values(x.slug).includes(key))?.id ?? null;
  };
  const categoryId = match(s.categories, q.get('category'));
  const tagId = match(s.tags, q.get('tag'));
  const page = Math.max(1, Number(q.get('page') ?? 1) || 1);
  const pageSize = Math.min(50, Math.max(1, Number(q.get('pageSize') ?? 10) || 10));

  const posts = s.posts.filter(
    (p) => (!categoryId || p.categoryIds.includes(categoryId)) && (!tagId || p.tagIds.includes(tagId)),
  );
  return {
    language: ctx.lang,
    posts: posts.slice((page - 1) * pageSize, page * pageSize).map((p) => presentPostSummary(ctx, p)),
    pagination: { page, pageSize, total: posts.length, totalPages: Math.ceil(posts.length / pageSize) },
  };
});
