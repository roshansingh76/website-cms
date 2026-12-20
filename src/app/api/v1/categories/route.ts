import { apiHandler, preflight, presentCategory } from '@/lib/headless';

export const dynamic = 'force-dynamic';
export const OPTIONS = preflight;

/** GET /api/v1/categories?lang=xx */
export const GET = apiHandler(async (ctx) => ({
  language: ctx.lang,
  categories: ctx.snapshot.categories.map((c) => ({
    ...presentCategory(ctx, c),
    postCount: ctx.snapshot.posts.filter((p) => p.categoryIds.includes(c.id)).length,
  })),
}));
