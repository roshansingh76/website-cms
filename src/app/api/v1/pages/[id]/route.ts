import { ApiError, apiHandler, preflight, presentPage } from '@/lib/headless';
import { parsePositiveSafeInteger } from '@/lib/ids';

export const dynamic = 'force-dynamic';
export const OPTIONS = preflight;

/** GET /api/v1/pages/:id?lang=xx — one page with resolved sections. Use id "home" for the homepage. */
export const GET = apiHandler<{ id: string }>(async (ctx, { id }) => {
  const pages = ctx.snapshot.pages;
  const numericId = id === 'home' || id === '404' ? null : parsePositiveSafeInteger(id);
  if (id !== 'home' && id !== '404' && numericId === null) throw new ApiError(400, 'invalid_id', 'Invalid page ID.');
  const page = id === 'home' ? pages.find((p) => p.isHome) : id === '404' ? pages.find((p) => p.isNotFound) : pages.find((p) => p.id === numericId);
  if (!page) throw new ApiError(404, 'not_found', 'Page not found.');
  return presentPage(ctx, page);
});
