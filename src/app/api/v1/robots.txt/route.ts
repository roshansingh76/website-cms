import { NextResponse } from 'next/server';
import { apiHandler, pagePath } from '@/lib/headless';

export const dynamic = 'force-dynamic';

/** GET /api/v1/robots.txt — custom rules from SEO settings plus the sitemap location (F12.3). */
export const GET = apiHandler(async (ctx) => {
  const s = ctx.snapshot;
  const base = s.website.siteUrl?.replace(/\/$/, '');
  const disallowed = s.pages
    .filter((p) => p.seo.noIndex)
    .flatMap((p) => s.website.languages.map((l) => `Disallow: ${pagePath(s, p, l)}`));
  const rules = s.seo?.robotsRules?.trim() || ['User-agent: *', 'Allow: /', ...disallowed].join('\n');
  const body = `${rules}\n${base ? `\nSitemap: ${base}/sitemap.xml\n` : ''}`;
  return new NextResponse(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, s-maxage=60' } });
});
