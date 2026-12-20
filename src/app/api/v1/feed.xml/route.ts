import { NextResponse } from 'next/server';
import { ApiError, apiHandler, postPath } from '@/lib/headless';
import { tr } from '@/lib/i18n';
import { stripHtml } from '@/lib/layout';

export const dynamic = 'force-dynamic';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * GET /api/v1/feed.xml?lang=xx — RSS 2.0 feed of the latest 50 published
 * posts, built from the live snapshot (v6.0). Like every /api/v1 route it
 * needs the site API key (Authorization: Bearer <key>); the external site
 * can proxy it to its own /feed.xml so feed readers need no key.
 */
export const GET = apiHandler(async (ctx) => {
  const s = ctx.snapshot;
  const d = s.website.defaultLanguage;
  const base = s.website.siteUrl?.replace(/\/$/, '');
  if (!base) throw new ApiError(422, 'site_url_missing', 'Set the website\'s Site URL in settings to generate a feed.');

  const items = s.posts.slice(0, 50).map((p) => {
    const link = base + postPath(s, p, ctx.lang);
    const title = tr(p.title, ctx.lang, d);
    const desc = stripHtml(tr(p.excerpt, ctx.lang, d) || tr(p.body, ctx.lang, d), 300);
    const when = new Date(p.publishedAt ?? p.updatedAt);
    return `  <item>
    <title>${esc(title)}</title>
    <link>${esc(link)}</link>
    <guid isPermaLink="true">${esc(link)}</guid>
    ${desc ? `<description>${esc(desc)}</description>\n    ` : ''}${Number.isNaN(when.getTime()) ? '' : `<pubDate>${when.toUTCString()}</pubDate>\n    `}${p.author?.name ? `<dc:creator>${esc(p.author.name)}</dc:creator>\n    ` : ''}</item>`;
  });

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel>
  <title>${esc(tr(s.seo?.siteTitle, ctx.lang, d) || s.website.name)}</title>
  <link>${esc(base)}</link>
  <description>${esc(stripHtml(tr(s.seo?.defaultDescription, ctx.lang, d), 300))}</description>
  <language>${esc(ctx.lang)}</language>
${items.join('\n')}
</channel>
</rss>`;
  const etag = `"feed-${ctx.versionNumber ?? 'live'}-${ctx.lang}"`;
  const headers = { 'Content-Type': 'application/rss+xml; charset=utf-8', 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=60', ETag: etag };
  if (ctx.req.headers.get('if-none-match') === etag) return new NextResponse(null, { status: 304, headers });
  return new NextResponse(xml, { headers });
});
