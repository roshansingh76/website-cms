import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/prisma';
import { hashApiKey } from '@/lib/api-keys';
import { buildSnapshot, getLiveSnapshot, type Snapshot, type SnapshotPage, type SnapshotPost } from '@/lib/snapshot';
import { resolveDeep, tr } from '@/lib/i18n';
import { appUrl } from '@/lib/mailer';
import { makeETag, normalizeMenuUrl } from '@/lib/layout';
import type { Website } from '@/generated/prisma';

/** URL prefix for blog posts and categories on the external site. */
export const BLOG_BASE = 'blog';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public extra?: Record<string, unknown>) {
    super(message);
  }
}

// ── CORS ──────────────────────────────────────────────────────────────────────

function originOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try { return new URL(url).origin; } catch { return null; }
}

function corsHeaders(req: NextRequest, allowed: string[]): Record<string, string> {
  const origin = req.headers.get('origin');
  if (!origin || !allowed.includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, X-Api-Key, Content-Type',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
}

export function preflight(req: NextRequest): NextResponse {
  // Preflight carries no credentials, so allow it broadly; the real request is checked strictly.
  const origin = req.headers.get('origin');
  return new NextResponse(null, {
    status: 204,
    headers: origin
      ? {
          'Access-Control-Allow-Origin': origin,
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Authorization, X-Api-Key, Content-Type',
          'Access-Control-Max-Age': '600',
          Vary: 'Origin',
        }
      : {},
  });
}

// ── Context ───────────────────────────────────────────────────────────────────

export interface ApiContext {
  req: NextRequest;
  website: Website;
  snapshot: Snapshot;
  lang: string;
  isPreview: boolean;
  versionNumber: number | null;
  allowedOrigins: string[];
}

function readApiKey(req: NextRequest): string | null {
  const auth = req.headers.get('authorization');
  if (auth?.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  return req.headers.get('x-api-key') ?? req.nextUrl.searchParams.get('api_key');
}

async function authenticate(req: NextRequest): Promise<{ website: Website; allowedOrigins: string[] }> {
  const raw = readApiKey(req);
  if (!raw) throw new ApiError(401, 'missing_api_key', 'Send your API key as "Authorization: Bearer <key>" or "X-Api-Key".');
  const key = await db.apiKey.findUnique({ where: { keyHash: hashApiKey(raw) }, include: { website: { include: { tenant: { select: { status: true } } } } } });
  if (!key || key.revokedAt) throw new ApiError(401, 'invalid_api_key', 'API key is invalid or revoked.');
  if (!key.lastUsedAt || Date.now() - key.lastUsedAt.getTime() > 5 * 60_000) {
    db.apiKey.update({ where: { id: key.id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);
  }
  const allowedOrigins = [
    ...((key.allowedOrigins as string[]) ?? []),
    originOf(key.website.siteUrl),
  ].filter((o): o is string => !!o);

  const { tenant, ...website } = key.website;
  if (tenant.status === 'SUSPENDED') {
    throw new ApiError(503, 'maintenance', 'This website is temporarily unavailable.', { maintenance: true });
  }
  return { website, allowedOrigins };
}

/** Resolves the snapshot to serve: live by default, draft with a valid `?preview=<token>` (F14.5). */
async function loadContext(req: NextRequest, website: Website, allowedOrigins: string[]): Promise<ApiContext> {
  const previewToken = req.nextUrl.searchParams.get('preview');
  let snapshot: Snapshot;
  let versionNumber: number | null = null;
  let isPreview = false;

  if (previewToken) {
    const link = await db.previewLink.findUnique({ where: { token: previewToken } });
    if (!link || link.websiteId !== website.id || link.expiresAt < new Date()) {
      throw new ApiError(403, 'invalid_preview', 'Preview link is invalid or expired.');
    }
    snapshot = await buildSnapshot(website.id);
    isPreview = true;
  } else {
    if (website.status === 'MAINTENANCE') {
      throw new ApiError(503, 'maintenance', 'This website is under maintenance.', { maintenance: true });
    }
    if (website.status === 'ARCHIVED' || website.status === 'DRAFT') {
      throw new ApiError(404, 'not_published', 'This website is not published.');
    }
    const live = await getLiveSnapshot(website.id);
    if (!live) throw new ApiError(404, 'not_published', 'This website has not been published yet.');
    snapshot = live.snapshot;
    versionNumber = live.versionNumber;
  }

  const requested = req.nextUrl.searchParams.get('lang');
  const lang = requested && snapshot.website.languages.includes(requested) ? requested : snapshot.website.defaultLanguage;
  return { req, website, snapshot, lang, isPreview, versionNumber, allowedOrigins };
}

/** Wraps a GET handler: authenticates, loads the snapshot, applies CORS, caching and error mapping. */
export function apiHandler<P>(
  fn: (ctx: ApiContext, params: P) => Promise<unknown | NextResponse>,
): (req: NextRequest, route: { params: Promise<P> }) => Promise<NextResponse> {
  return async (req, route) => {
    let cors: Record<string, string> = {};
    try {
      const { website, allowedOrigins } = await authenticate(req);
      cors = corsHeaders(req, allowedOrigins);
      const ctx = await loadContext(req, website, allowedOrigins);
      const result = await fn(ctx, await route.params);
      if (result instanceof NextResponse) {
        for (const [k, v] of Object.entries(cors)) result.headers.set(k, v);
        return result;
      }
      // v6.0: ETag revalidation — repeat polls and CDN hits with a matching
      // If-None-Match answer 304 with no body instead of the full JSON.
      const etag = ctx.isPreview || !ctx.versionNumber
        ? null
        : makeETag([ctx.website.id, ctx.versionNumber, ctx.lang, ctx.req.nextUrl.pathname, ctx.req.nextUrl.search]);
      const headers: Record<string, string> = {
        ...cors,
        // Live content becomes visible within a minute of publishing (F14.2).
        'Cache-Control': ctx.isPreview ? 'no-store' : 'public, s-maxage=30, stale-while-revalidate=30',
        Vary: 'Authorization, X-Api-Key, Origin',
        ...(ctx.versionNumber ? { 'X-CMS-Version': String(ctx.versionNumber) } : {}),
        ...(etag ? { ETag: etag } : {}),
      };
      if (etag && ctx.req.headers.get('if-none-match') === etag) {
        return new NextResponse(null, { status: 304, headers });
      }
      return NextResponse.json(result, { headers });
    } catch (e) {
      return errorResponse(e, cors);
    }
  };
}

export function errorResponse(e: unknown, headers: Record<string, string> = {}): NextResponse {
  if (e instanceof ApiError) {
    return NextResponse.json({ error: { code: e.code, message: e.message }, ...e.extra }, { status: e.status, headers: { ...headers, 'Cache-Control': 'no-store' } });
  }
  console.error('[headless]', e);
  return NextResponse.json({ error: { code: 'server_error', message: 'Internal error' } }, { status: 500, headers });
}

// ── Presentation ──────────────────────────────────────────────────────────────

export function absoluteUrl(url: string): string {
  return /^https?:\/\//.test(url) ? url : appUrl(url.startsWith('/') ? url : `/${url}`);
}

export function presentMedia(snap: Snapshot, id: string | number | null | undefined, lang: string) {
  if (!id) return null;
  const key = String(id);
  const m = snap.media[key];
  if (typeof id === 'string' && /^https?:\/\//.test(id) && !m) {
    return { id: null, url: absoluteUrl(id), type: 'IMAGE', width: null, height: null, alt: null, variants: {} };
  }
  if (!m) return null;
  const variants = (m.variants ?? {}) as Record<string, string>;
  return {
    id,
    url: absoluteUrl(m.url),
    type: m.type,
    width: m.width,
    height: m.height,
    alt: tr(m.alt, lang, snap.website.defaultLanguage),
    variants: Object.fromEntries(Object.entries(variants).map(([w, u]) => [w, absoluteUrl(u)])),
  };
}

const langPrefix = (snap: Snapshot, lang: string) => (lang === snap.website.defaultLanguage ? '' : `/${lang}`);

function slugFor(slug: Record<string, string>, snap: Snapshot, lang: string): string {
  return slug[lang] || slug[snap.website.defaultLanguage] || Object.values(slug)[0] || '';
}

/** Full path of a page in a language, including parents and language prefix (F5.2, F13.4). */
export function pagePath(snap: Snapshot, page: SnapshotPage, lang: string): string {
  if (page.isHome) return langPrefix(snap, lang) || '/';
  const parts: string[] = [];
  const seen = new Set<number>();
  let cur: SnapshotPage | undefined = page;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    parts.unshift(slugFor(cur.slug, snap, lang));
    cur = cur.parentPageId ? snap.pages.find((p) => p.id === cur!.parentPageId) : undefined;
  }
  return `${langPrefix(snap, lang)}/${parts.filter(Boolean).join('/')}`;
}

export function postPath(snap: Snapshot, post: SnapshotPost, lang: string): string {
  return `${langPrefix(snap, lang)}/${BLOG_BASE}/${slugFor(post.slug, snap, lang)}`;
}

export function categoryPath(snap: Snapshot, cat: { slug: Record<string, string> }, lang: string): string {
  return `${langPrefix(snap, lang)}/${BLOG_BASE}/category/${slugFor(cat.slug, snap, lang)}`;
}

function alternates(snap: Snapshot, pathFor: (lang: string) => string) {
  return Object.fromEntries(snap.website.languages.map((l) => [l, pathFor(l)]));
}

/** Collects media referenced anywhere inside section content, so clients can render images. */
function referencedMedia(snap: Snapshot, value: unknown, lang: string, out: Record<string, unknown> = {}) {
  if (typeof value === 'string' && snap.media[value] && !out[value]) out[value] = presentMedia(snap, value, lang);
  else if (Array.isArray(value)) value.forEach((v) => referencedMedia(snap, v, lang, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => referencedMedia(snap, v, lang, out));
  return out;
}

export function resolve<T = unknown>(ctx: ApiContext, value: unknown): T {
  const { snapshot: s, lang } = ctx;
  return resolveDeep(value, lang, s.website.defaultLanguage, s.website.languages) as T;
}

export function presentPageSummary(ctx: ApiContext, page: SnapshotPage) {
  const { snapshot: s, lang } = ctx;
  return {
    id: page.id,
    title: tr(page.title, lang, s.website.defaultLanguage),
    path: pagePath(s, page, lang),
    parentId: page.parentPageId,
    isHome: page.isHome,
    showInMenu: page.showInMenu,
    order: page.order,
    updatedAt: page.updatedAt,
  };
}

export function presentPage(ctx: ApiContext, page: SnapshotPage) {
  const { snapshot: s, lang } = ctx;
  const d = s.website.defaultLanguage;
  const sections = page.sections.map((sec) => ({ id: sec.id, type: sec.type, variant: sec.variant, content: resolve(ctx, sec.content) }));
  return {
    ...presentPageSummary(ctx, page),
    alternates: alternates(s, (l) => pagePath(s, page, l)),
    seo: {
      title: tr(page.seo.title, lang, d) || tr(page.title, lang, d),
      description: tr(page.seo.description, lang, d) || tr(s.seo?.defaultDescription, lang, d),
      image: presentMedia(s, page.seo.image ?? s.seo?.defaultShareImageId, lang),
      noIndex: page.seo.noIndex,
    },
    sections,
    media: referencedMedia(s, page.sections.map((x) => x.content), lang),
  };
}

export function presentPostSummary(ctx: ApiContext, post: SnapshotPost) {
  const { snapshot: s, lang } = ctx;
  const d = s.website.defaultLanguage;
  return {
    id: post.id,
    title: tr(post.title, lang, d),
    slug: slugFor(post.slug, s, lang),
    path: postPath(s, post, lang),
    excerpt: tr(post.excerpt, lang, d),
    featuredImage: presentMedia(s, post.featuredImageId, lang),
    author: post.author,
    categories: s.categories.filter((c) => post.categoryIds.includes(c.id)).map((c) => presentCategory(ctx, c)),
    tags: s.tags.filter((t) => post.tagIds.includes(t.id)).map((t) => ({ id: t.id, name: tr(t.name, lang, d), slug: slugFor(t.slug, s, lang) })),
    publishedAt: post.publishedAt,
  };
}

export function presentPost(ctx: ApiContext, post: SnapshotPost) {
  const { snapshot: s, lang } = ctx;
  const d = s.website.defaultLanguage;
  return {
    ...presentPostSummary(ctx, post),
    body: resolve(ctx, post.body),
    alternates: alternates(s, (l) => postPath(s, post, l)),
    seo: {
      title: tr(post.seo.title, lang, d) || tr(post.title, lang, d),
      description: tr(post.seo.description, lang, d) || tr(post.excerpt, lang, d),
      image: presentMedia(s, post.seo.image ?? post.featuredImageId ?? s.seo?.defaultShareImageId, lang),
    },
  };
}

export function presentCategory(ctx: ApiContext, c: Snapshot['categories'][number]) {
  const { snapshot: s, lang } = ctx;
  return { id: c.id, name: tr(c.name, lang, s.website.defaultLanguage), slug: slugFor(c.slug, s, lang), path: categoryPath(s, c, lang) };
}

/** Turns menu items into a nested tree with resolved hrefs (F7.2, F7.3). */
export function presentMenu(ctx: ApiContext, items: Snapshot['menus']['header']) {
  const { snapshot: s, lang } = ctx;
  const href = (i: (typeof items)[number]): string | null => {
    switch (i.linkType) {
      case 'URL': return normalizeMenuUrl(i.url);
      case 'PAGE': { const p = s.pages.find((x) => x.id === i.targetId); return p ? pagePath(s, p, lang) : null; }
      case 'POST': { const p = s.posts.find((x) => x.id === i.targetId); return p ? postPath(s, p, lang) : null; }
      case 'CATEGORY': { const c = s.categories.find((x) => x.id === i.targetId); return c ? categoryPath(s, c, lang) : null; }
      case 'SECTION': {
        const page = s.pages.find((p) => p.sections.some((sec) => sec.id === i.targetId));
        return page ? `${pagePath(s, page, lang)}#section-${i.targetId}` : null;
      }
      default: return null;
    }
  };
  const node = (i: (typeof items)[number]) => ({
    id: i.id, label: tr(i.label, lang, s.website.defaultLanguage), href: href(i), openInNewTab: i.openInNewTab,
  });
  return items
    .filter((i) => !i.parentItemId)
    .sort((a, b) => a.order - b.order)
    .map((i) => ({ ...node(i), children: items.filter((c) => c.parentItemId === i.id).sort((a, b) => a.order - b.order).map(node) }))
    .filter((i) => i.href !== null || i.children.length > 0);
}

export function presentLocation(ctx: ApiContext, l: Snapshot['locations'][number]) {
  return { ...resolve<Record<string, unknown>>(ctx, l) };
}

/** Strips the language prefix from a path, returning the language it selects. */
export function splitLangPath(snap: Snapshot, rawPath: string): { lang: string; rest: string } {
  const path = `/${rawPath.replace(/^\/+|\/+$/g, '')}`;
  const [, first] = path.split('/');
  if (first && first !== snap.website.defaultLanguage && snap.website.languages.includes(first)) {
    return { lang: first, rest: path.slice(first.length + 1) || '/' };
  }
  return { lang: snap.website.defaultLanguage, rest: path };
}
