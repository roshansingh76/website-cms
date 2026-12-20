import { apiHandler, preflight, presentPageSummary } from '@/lib/headless';

export const dynamic = 'force-dynamic';
export const OPTIONS = preflight;

/** GET /api/v1/pages?lang=xx — all published pages with their paths (for static generation). */
export const GET = apiHandler(async (ctx) => ({
  language: ctx.lang,
  pages: ctx.snapshot.pages.filter((p) => !p.isNotFound).map((p) => presentPageSummary(ctx, p)),
}));
