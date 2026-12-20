import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/prisma';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;

  // Look up the preview link by token
  const link = await db.previewLink.findUnique({ where: { token } });

  if (!link || link.expiresAt < new Date()) {
    return new NextResponse('Preview link not found or expired', { status: 404 });
  }

  // Redirect to the draft-preview renderer (GET /api/preview), which
  // authorizes via this token — there is no public /preview/[id] page;
  // the published site is served by the headless API on the client's domain.
  const target = new URL('/api/preview', _request.url);
  target.searchParams.set('websiteId', String(link.websiteId));
  target.searchParams.set('token', token);
  const response = NextResponse.redirect(target);

  // Cookie lives for the rest of the link's life (links last 7 days, F14.5).
  const remainingSeconds = Math.max(0, Math.floor((link.expiresAt.getTime() - Date.now()) / 1000));
  response.cookies.set('preview_token', token, {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: remainingSeconds,
    path: '/',
  });

  return response;
}
