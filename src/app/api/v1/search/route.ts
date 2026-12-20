import { apiHandler, pagePath, postPath } from '@/lib/headless';
import { tr } from '@/lib/i18n';
import { stripHtml } from '@/lib/layout';

export const dynamic = 'force-dynamic';

/**
 * GET /api/v1/search?q=term&lang=xx&limit=20 — lightweight site search over
 * the live snapshot (v6.0): page + post titles rank first, then excerpts,
 * then body text. Runs in memory over the already-loaded snapshot, so it
 * costs no extra queries; results are capped and carry a short snippet
 * around the match for instant-results UIs on the external site.
 */
export const GET = apiHandler(async (ctx) => {
  const s = ctx.snapshot;
  const d = s.website.defaultLanguage;
  const q = (ctx.req.nextUrl.searchParams.get('q') ?? '').trim().toLowerCase();
  const limit = Math.min(50, Math.max(1, Number(ctx.req.nextUrl.searchParams.get('limit') ?? 20) || 20));
  if (q.length < 2) return { query: q, language: ctx.lang, results: [] };

  type Hit = { type: 'page' | 'post'; id: number; title: string; path: string; snippet: string; score: number };
  const results: Hit[] = [];

  const snippetFor = (text: string) => {
    const i = text.toLowerCase().indexOf(q);
    if (i < 0) return stripHtml(text, 180);
    const start = Math.max(0, i - 70);
    return `${start > 0 ? '…' : ''}${text.slice(start, i + q.length + 110).trim()}${i + q.length + 110 < text.length ? '…' : ''}`;
  };

  for (const p of s.pages) {
    if (p.isNotFound) continue;
    const title = tr(p.title, ctx.lang, d);
    const bodyText = stripHtml(JSON.stringify(p.sections.map((x) => x.content)));
    const hayTitle = title.toLowerCase();
    const hayBody = bodyText.toLowerCase();
    let score = 0;
    if (hayTitle.includes(q)) score += 10;
    if (hayBody.includes(q)) score += 3;
    if (score) results.push({ type: 'page', id: p.id, title, path: pagePath(s, p, ctx.lang), snippet: snippetFor(hayTitle.includes(q) ? title : bodyText), score });
  }
  for (const p of s.posts) {
    const title = tr(p.title, ctx.lang, d);
    const excerpt = stripHtml(tr(p.excerpt, ctx.lang, d));
    const bodyText = stripHtml(tr(p.body, ctx.lang, d));
    let score = 0;
    if (title.toLowerCase().includes(q)) score += 10;
    if (excerpt.toLowerCase().includes(q)) score += 5;
    if (bodyText.toLowerCase().includes(q)) score += 2;
    if (score) {
      const source = excerpt.toLowerCase().includes(q) ? excerpt : bodyText;
      results.push({ type: 'post', id: p.id, title, path: postPath(s, p, ctx.lang), snippet: snippetFor(source), score });
    }
  }

  results.sort((a, b) => b.score - a.score);
  return { query: q, language: ctx.lang, results: results.slice(0, limit) };
});
