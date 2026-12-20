import { NextResponse } from 'next/server';
import {
  ApiError, BLOG_BASE, apiHandler, categoryPath, pagePath, postPath, preflight,
  presentCategory, presentPage, presentPost, presentPostSummary, splitLangPath,
} from '@/lib/headless';

export const dynamic = 'force-dynamic';
export const OPTIONS = preflight;

/**
 * GET /api/v1/resolve?path=/hi/services/web-design
 *
 * One call per visitor request: resolves a URL path on the external site to a page,
 * post, category listing, redirect, or the template's 404 page (with status 404).
 */
export const GET = apiHandler(async (baseCtx) => {
  const s = baseCtx.snapshot;
  const raw = baseCtx.req.nextUrl.searchParams.get('path') ?? '/';
  const normalized = `/${raw.split('?')[0].replace(/^\/+|\/+$/g, '')}`;

  // F12.4 redirects (matched before content so old slugs keep working).
  const redirect = s.redirects.find((r) => r.fromPath.replace(/\/+$/, '') === normalized.replace(/\/+$/, '') || r.fromPath === normalized);
  if (redirect) return { type: 'redirect', to: redirect.toPath, status: redirect.type };

  const { lang, rest } = splitLangPath(s, normalized);
  const ctx = { ...baseCtx, lang };
  const fullPath = normalized === '/' ? '/' : normalized;

  const page = s.pages.find((p) => !p.isNotFound && pagePath(s, p, lang) === fullPath);
  if (page) return { type: 'page', language: lang, page: presentPage(ctx, page) };

  const blogPrefix = `/${BLOG_BASE}/`;
  if (rest.startsWith(blogPrefix)) {
    const post = s.posts.find((p) => postPath(s, p, lang) === fullPath);
    if (post) return { type: 'post', language: lang, post: presentPost(ctx, post) };
    const cat = s.categories.find((c) => categoryPath(s, c, lang) === fullPath);
    if (cat) {
      const pageNum = Math.max(1, Number(ctx.req.nextUrl.searchParams.get('page') ?? 1));
      const pageSize = Math.min(50, Math.max(1, Number(ctx.req.nextUrl.searchParams.get('pageSize') ?? 10)));
      const posts = s.posts.filter((p) => p.categoryIds.includes(cat.id));
      return {
        type: 'category',
        language: lang,
        category: presentCategory(ctx, cat),
        posts: posts.slice((pageNum - 1) * pageSize, pageNum * pageSize).map((p) => presentPostSummary(ctx, p)),
        pagination: { page: pageNum, pageSize, total: posts.length, totalPages: Math.ceil(posts.length / pageSize) },
      };
    }
  }

  const notFound = s.pages.find((p) => p.isNotFound);
  if (!notFound) throw new ApiError(404, 'not_found', 'No content at this path.');
  return NextResponse.json(
    { type: 'not_found', language: lang, page: presentPage(ctx, notFound) },
    { status: 404, headers: { 'Cache-Control': 'public, s-maxage=30' } },
  );
});
