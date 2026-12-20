// ── NextAuth (Node runtime) ──────────────────────────────────────────────────
// REDESIGN CHANGES vs original:
//  1. Config (incl. callbacks/pages) now lives in the edge-safe
//     lib/auth.config.ts so middleware.ts can reuse it without Prisma/bcrypt.
//  2. Explicit session lifetime (7 days, refreshed hourly when active).
//     lastLoginAt is updated via the signIn *event* (fire-and-forget) instead
//     of blocking authorize() on an extra UPDATE during every login.
//  3. previewLogin() server action support (see actions/auth.ts) lets the
//     login page run a proper two-step flow: password first, authenticator
//     code ONLY if the account actually has 2FA enabled.
import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { db } from '@/lib/prisma';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { verifyTotp } from '@/lib/totp';
import { rateLimit } from '@/lib/rate-limit';
import { verifyStep1Token } from '@/lib/login-step-token';
import { authConfig } from '@/lib/auth.config';

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

const SEVEN_DAYS = 60 * 60 * 24 * 7;

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
        totpCode: { label: '2FA Code', type: 'text' },
        step1Token: { label: 'Step 1 Token', type: 'text' },
      },
      async authorize(credentials) {
        // ── Two-step path: password already verified by previewLogin() ──
        // The 2-minute HMAC token proves step 1; TOTP (if enabled) is still
        // enforced here before any session is minted. No second bcrypt hit.
        const step1Token = (credentials as Record<string, unknown>)?.step1Token;
        if (typeof step1Token === 'string' && step1Token) {
          const tokenEmail = verifyStep1Token(step1Token);
          const claimed = String((credentials as Record<string, unknown>).email ?? '').trim().toLowerCase();
          if (!tokenEmail || tokenEmail !== claimed) return null;
          const user = await db.user.findUnique({ where: { email: tokenEmail }, include: { tenant: true } });
          if (!user || user.status !== 'active') return null;
          if (user.tenant?.status === 'SUSPENDED') return null;
          if (user.twoFactorEnabled) {
            const code = String((credentials as Record<string, unknown>).totpCode ?? '').trim();
            if (!user.twoFactorSecret || !verifyTotp(user.twoFactorSecret, code)) return null;
          }
          return {
            id: String(user.id),
            email: user.email,
            name: user.name,
            role: user.role,
            tenantId: user.tenantId != null ? String(user.tenantId) : null,
          };
        }
        // ── Legacy single-step path (email + password [+ TOTP]) ──
        const parsed = loginSchema.safeParse(credentials);
        if (!parsed.success) return null;
        if (!rateLimit(`login:${parsed.data.email.toLowerCase()}`, 10, 15 * 60_000)) return null;
        const user = await db.user.findUnique({
          where: { email: parsed.data.email.toLowerCase() },
          include: { tenant: true },
        });
        if (!user || user.status !== 'active') return null;
        if (user.tenant?.status === 'SUSPENDED') return null;
        const valid = await bcrypt.compare(parsed.data.password, user.passwordHash);
        if (!valid) return null;
        if (user.twoFactorEnabled) {
          const code = String((credentials as Record<string, unknown>).totpCode ?? '').trim();
          if (!user.twoFactorSecret || !verifyTotp(user.twoFactorSecret, code)) return null;
        }
        return {
          id: String(user.id),
          email: user.email,
          name: user.name,
          role: user.role,
          tenantId: user.tenantId != null ? String(user.tenantId) : null,
        };
      },
    }),
  ],
  session: { strategy: 'jwt', maxAge: SEVEN_DAYS, updateAge: 60 * 60 },
  events: {
    async signIn({ user }) {
      const id = Number(user.id);
      if (!Number.isNaN(id)) {
        await db.user.update({ where: { id }, data: { lastLoginAt: new Date() } }).catch(() => undefined);
      }
    },
  },
});
