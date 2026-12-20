// ── Edge-safe NextAuth config ────────────────────────────────────────────────
// Used by BOTH middleware.ts (Edge runtime) and lib/auth.ts (Node runtime).
// This file must never import Prisma or bcrypt — middleware runs on the edge
// and cannot load them. All DB/password work stays in lib/auth.ts authorize().
import type { NextAuthConfig } from 'next-auth';
import { NextResponse } from 'next/server';

const PUBLIC_AUTH_PATHS = ['/login', '/register', '/forgot-password', '/reset-password', '/verify-email'];

function isPublicPath(pathname: string): boolean {
  return (
    PUBLIC_AUTH_PATHS.includes(pathname) ||
    pathname.startsWith('/invite/') ||
    pathname.startsWith('/api/auth') // also excluded by the matcher, kept for clarity
  );
}

export const authConfig = {
  // No providers here: Credentials (with DB + bcrypt) is added in lib/auth.ts.
  providers: [],
  pages: { signIn: '/login' },
  session: { strategy: 'jwt' },
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = user.role;
        token.tenantId = user.tenantId;
      }
      return token;
    },
    session({ session, token }) {
      (session.user as { id: string }).id = typeof token.id === 'string' ? token.id : '';
      (session.user as { role?: string }).role = token.role as string | undefined;
      (session.user as { tenantId?: string | null }).tenantId =
        typeof token.tenantId === 'string' ? token.tenantId : null;
      return session;
    },
    // Runs in middleware before any page/layout: one cheap JWT check decides
    // "may this request render at all", instead of every layout doing its own
    // auth() + DB waterfall. DB freshness (suspended users, role changes) is
    // still enforced in lib/guards.ts getCurrentUser() — cached per request.
    authorized({ auth, request: { nextUrl } }) {
      const pathname = nextUrl.pathname;
      const user = auth?.user as { role?: string } | undefined;

      if (!user) {
        // Returning false redirects to pages.signIn (/login?callbackUrl=…)
        return isPublicPath(pathname) ? true : false;
      }
      // Already signed in: auth pages bounce to the role's home.
      if (pathname === '/login' || pathname === '/register') {
        return NextResponse.redirect(new URL(user.role === 'SUPER_ADMIN' ? '/admin' : '/', nextUrl));
      }
      // Super-admin console is platform-only (layouts re-check against the DB).
      if (pathname.startsWith('/admin') && user.role !== 'SUPER_ADMIN') {
        return NextResponse.redirect(new URL('/', nextUrl));
      }
      return true;
    },
  },
} satisfies NextAuthConfig;

export default authConfig;
