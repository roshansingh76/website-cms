import { ApiError, apiHandler, preflight, presentPost } from '@/lib/headless';
import { parsePositiveSafeInteger } from '@/lib/ids';

export const dynamic = 'force-dynamic';
export const OPTIONS = preflight;

/** GET /api/v1/posts/:slugOrId?lang=xx */
export const GET = apiHandler<{ slug: string }>(async (ctx, { slug }) => {
  const numericId = parsePositiveSafeInteger(slug);
  const post = ctx.snapshot.posts.find((p) => p.id === numericId || Object.values(p.slug).includes(slug));
  if (!post) throw new ApiError(404, 'not_found', 'Post not found.');
  return presentPost(ctx, post);
});
