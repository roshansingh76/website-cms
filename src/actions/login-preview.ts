'use server';

// ── REDESIGN: login step 1 (password check only, NO session created) ─────────
// Lets the login UI offer a proper two-step flow:
//   step 1: email + password  → previewLogin()
//   step 2: authenticator code (ONLY shown when the account has 2FA on)
//           → signIn() with the short-lived step-1 token (see
//             lib/login-step-token.ts) + TOTP code.
// Distinct outcomes let the UI show accurate messages ("account suspended"
// vs "invalid email or password" vs "code isn't correct") instead of the
// original single vague error for every failure. Responses never reveal
// whether an email exists beyond what a correct password already proves.
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { db } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { signStep1Token } from '@/lib/login-step-token';

export type PreviewLoginResult =
  | { status: 'ok'; needsTotp: boolean; token: string }
  | { status: 'invalid' }
  | { status: 'suspended' }
  | { status: 'rate-limited' };

const Schema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(200),
});

export async function previewLogin(input: { email: string; password: string }): Promise<PreviewLoginResult> {
  const parsed = Schema.safeParse(input);
  if (!parsed.success) return { status: 'invalid' };
  const email = parsed.data.email.toLowerCase();

  // Same bucket as authorize() so step-1 attempts count toward the limit.
  if (!rateLimit(`login:${email}`, 10, 15 * 60_000)) return { status: 'rate-limited' };

  const user = await db.user.findUnique({ where: { email }, include: { tenant: true } });
  if (!user) return { status: 'invalid' };

  const valid = await bcrypt.compare(parsed.data.password, user.passwordHash);
  if (!valid) return { status: 'invalid' };

  if (user.status !== 'active' || user.tenant?.status === 'SUSPENDED') return { status: 'suspended' };

  return { status: 'ok', needsTotp: user.twoFactorEnabled, token: signStep1Token(email) };
}
