import { NextResponse } from 'next/server';
import { ApiError, apiHandler, categoryPath, pagePath, postPath } from '@/lib/headless';

export const dynamic = 'force-dynamic';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** GET /api/v1/sitemap.xml — built from the live snapshot, so it changes on every publish (F12.3). */
export const GET = apiHandler(async (ctx) => {
  const s = ctx.snapshot;
  const base = s.website.siteUrl?.replace(/\/$/, '');
  if (!base) throw new ApiError(422, 'site_url_missing', 'Set the website\'s Site URL in settings to generate a sitemap.');
  const langs = s.website.languages;

  const entry = (pathFor: (l: string) => string, lastmod: string) =>
    langs.map((l) => `  <url>
    <loc>${esc(base + pathFor(l))}</loc>
    <lastmod>${lastmod}</lastmod>
${langs.length > 1 ? langs.map((alt) => `    <xhtml:link rel="alternate" hreflang="${alt}" href="${esc(base + pathFor(alt))}"/>`).join('\n') + '\n' : ''}  </url>`).join('\n');

  const urls = [
    ...s.pages.filter((p) => !p.isNotFound && !p.seo.noIndex).map((p) => entry((l) => pagePath(s, p, l), p.updatedAt)),
    ...s.posts.map((p) => entry((l) => postPath(s, p, l), p.updatedAt)),
    ...s.categories.map((c) => entry((l) => categoryPath(s, c, l), new Date().toISOString())),
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls.join('\n')}
</urlset>`;
  // v6.0: version-based ETag so crawlers/CDNs revalidate with a cheap 304.
  const etag = `"sitemap-${ctx.versionNumber ?? 'live'}"`;
  const headers = { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=60', ETag: etag };
  if (ctx.req.headers.get('if-none-match') === etag) return new NextResponse(null, { status: 304, headers });
  return new NextResponse(xml, { headers });
});
