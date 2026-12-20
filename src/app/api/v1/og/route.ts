import { NextRequest } from 'next/server';
import { ImageResponse } from 'next/og';
import React from 'react';
import { getLiveSnapshot } from '@/lib/snapshot';
import { tr } from '@/lib/i18n';
import { parsePositiveSafeInteger } from '@/lib/ids';

export const dynamic = 'force-dynamic';

/**
 * GET /api/v1/og?websiteId=1&lang=en&title=...&subtitle=... — dynamic
 * 1200x630 Open Graph share image generated from the PUBLISHED snapshot
 * (site name + theme primary colour + SEO title/description), so shared
 * links look branded without anyone uploading a share image (v6.0).
 *
 * Deliberately NOT api-key authenticated: crawlers fetching og:image send
 * no credentials, and everything rendered here is already-public published
 * data (name, colours, titles). Unpublished sites 404. The preview
 * renderer links here automatically when a page/post has no share image.
 * Long CDN cache: the URL only changes meaningfully at publish time.
 */
export async function GET(req: NextRequest) {
  const websiteId = parsePositiveSafeInteger(req.nextUrl.searchParams.get('websiteId'));
  if (!websiteId) return new Response('Missing websiteId.', { status: 400 });
  const live = await getLiveSnapshot(websiteId);
  if (!live) return new Response('Not published.', { status: 404 });
  const s = live.snapshot;
  const d = s.website.defaultLanguage;
  const langParam = req.nextUrl.searchParams.get('lang');
  const lang = langParam && s.website.languages.includes(langParam) ? langParam : d;

  const title = (req.nextUrl.searchParams.get('title') || tr(s.seo?.siteTitle, lang, d) || s.website.name).slice(0, 140);
  const subtitle = (req.nextUrl.searchParams.get('subtitle') || tr(s.seo?.defaultDescription, lang, d) || '').slice(0, 220);
  const bg = s.theme?.primaryColor && /^#[0-9a-fA-F]{6}$/.test(s.theme.primaryColor) ? s.theme.primaryColor : '#2563eb';
  const host = s.website.siteUrl?.replace(/^https?:\/\//, '').replace(/\/$/, '') ?? '';

  const el = React.createElement(
    'div',
    { style: { display: 'flex', flexDirection: 'column', justifyContent: 'space-between', width: '100%', height: '100%', padding: '64px', background: bg, color: '#fff', fontFamily: 'sans-serif' } },
    React.createElement('div', { style: { fontSize: 28, fontWeight: 700, letterSpacing: 3 } }, s.website.name.toUpperCase()),
    React.createElement(
      'div',
      { style: { display: 'flex', flexDirection: 'column' } },
      React.createElement('div', { style: { fontSize: 64, fontWeight: 800, lineHeight: 1.1 } }, title),
      subtitle ? React.createElement('div', { style: { fontSize: 30, opacity: 0.85, marginTop: 24, lineHeight: 1.35 } }, subtitle) : null,
    ),
    React.createElement('div', { style: { fontSize: 24, opacity: 0.75 } }, host),
  );

  const res = new ImageResponse(el, { width: 1200, height: 630 });
  res.headers.set('Cache-Control', 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800');
  return res;
}
