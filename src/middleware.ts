// ── Middleware (Edge) — NEW FILE ─────────────────────────────────────────────
// The original app had NO middleware, which caused two bugs:
//  1. (dashboard)/layout.tsx read an `x-pathname` header that nothing ever set,
//     so the Sidebar's active state was always wrong.
//  2. Auth redirects only happened inside layouts, after auth() + DB queries
//     had already run (slow waterfall on every navigation).
// Fix: a separate edge-safe NextAuth instance (auth.config has no Prisma/
// bcrypt imports) guards routes by JWT only, sets x-pathname, and enforces
// the /admin role gate. DB-backed freshness checks stay in lib/guards.ts.
import NextAuth from 'next-auth';
import { NextResponse } from 'next/server';
import authConfig from '@/lib/auth.config';

const { auth } = NextAuth(authConfig);

export default auth((req) => {
  // Set `x-pathname` on the REQUEST headers so server layouts can read it
  // via headers() (setting it on the response would never reach layouts).
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set('x-pathname', req.nextUrl.pathname);
  return NextResponse.next({ request: { headers: requestHeaders } });
});

// Run on pages only — never on API routes (they authenticate themselves via
// API keys / session checks) or static assets.
export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)'],
};
