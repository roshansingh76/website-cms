'use server';

import { db } from '@/lib/prisma';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { logAudit } from '@/lib/audit';
import { run, requireUser, ActionError } from '@/lib/guards';
import { generateTotpSecret, verifyTotp, totpUri } from '@/lib/totp';
import { randomToken, sha256 } from '@/lib/tokens';
import { sendMail, appUrl } from '@/lib/mailer';
import { checkSubUserLimit } from '@/lib/plan-limits';
import type { ActionResult } from '@/types';
import type { Plan } from '@/generated/prisma';

// ── Schemas ───────────────────────────────────────────────────────────────────

const RegisterSchema = z.object({
  tenantName: z.string().trim().min(1),
  email: z.string().email(),
  password: z.string().min(8),
  name: z.string().trim().min(1),
  planId: z.coerce.number().int().positive().safe(),
});

const AcceptInvitationSchema = z.object({
  token: z.string().min(1),
  password: z.string().min(8),
  name: z.string().trim().min(1).optional(),
});

const UserIdSchema = z.object({
  userId: z.coerce.number().int().positive().safe(),
});

const Enable2FASchema = z.object({
  userId: z.coerce.number().int().positive().safe(),
  code: z.string().length(6),
});

const Disable2FASchema = Enable2FASchema;

const TokenEmailSchema = z.object({ email: z.string().email() });
const ResetPasswordSchema = z.object({
  token: z.string().min(1),
  password: z.string().min(8),
});
const UpdateProfileSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
});

// ── Helpers ───────────────────────────────────────────────────────────────────

const VERIFY_TTL_MS = 24 * 60 * 60_000;
const RESET_TTL_MS = 60 * 60_000;

/** Issues a one-time auth token (stored hashed) and emails the raw token (F1.1). */
export async function issueAuthToken(userId: number, type: 'email_verify' | 'password_reset', ttlMs: number) {
  const raw = randomToken(32);
  await db.authToken.create({
    data: { userId, type, tokenHash: sha256(raw), expiresAt: new Date(Date.now() + ttlMs) },
  });
  return raw;
}

async function consumeAuthToken(rawToken: string, type: 'email_verify' | 'password_reset') {
  const rec = await db.authToken.findUnique({ where: { tokenHash: sha256(rawToken) } });
  if (!rec || rec.type !== type || rec.usedAt || rec.expiresAt < new Date()) {
    throw new ActionError('This link is invalid or has expired. Request a new one.');
  }
  await db.authToken.update({ where: { id: rec.id }, data: { usedAt: new Date() } });
  return rec;
}

/** Only the account owner themselves may manage their own 2FA secret. */
async function requireSelf(userId: number) {
  const user = await requireUser();
  if (user.id !== userId) throw new ActionError('You can only change your own 2FA settings.');
  return user;
}

// ── Actions ───────────────────────────────────────────────────────────────────

/** Subscription plans available to the public registration flow. */
export async function listRegistrationPlans(): Promise<ActionResult<Plan[]>> {
  return run(() => db.plan.findMany({ orderBy: { name: 'asc' } }));
}

/**
 * Creates a new Tenant and its owner (Client) user in one transaction,
 * then emails an email-verification token (F1.1). Public entry point.
 */
export async function register(
  input: z.infer<typeof RegisterSchema>
): Promise<ActionResult<{ tenantId: number; userId: number }>> {
  return run(async () => {
    const data = RegisterSchema.parse(input);
    const email = data.email.toLowerCase();
    const plan = await db.plan.findUnique({ where: { id: data.planId }, select: { id: true } });
    if (!plan) throw new ActionError('Please select a valid plan.');
    if (await db.user.findUnique({ where: { email }, select: { id: true } })) {
      throw new ActionError('An account with this email already exists. Try signing in.');
    }
    const passwordHash = await bcrypt.hash(data.password, 12);
    // Tenant.ownerUserId is required, so create the owner first, then the tenant, then link them.
    const { tenant, user } = await db.$transaction(async (tx) => {
      const createdUser = await tx.user.create({
        data: { email, passwordHash, name: data.name, role: 'CLIENT', status: 'active' },
      });
      const createdTenant = await tx.tenant.create({
        data: { name: data.tenantName, planId: plan.id, status: 'ACTIVE', ownerUserId: createdUser.id },
      });
      const linkedUser = await tx.user.update({
        where: { id: createdUser.id },
        data: { tenantId: createdTenant.id },
      });
      return { tenant: createdTenant, user: linkedUser };
    });
    const raw = await issueAuthToken(user.id, 'email_verify', VERIFY_TTL_MS);
    await sendMail({
      to: email,
      subject: 'Verify your Project CMS email',
      text: `Welcome to Project CMS, ${data.name}.\n\nVerify your email (valid 24 hours):\n${appUrl(`/verify-email?token=${raw}`)}\n\nIf you did not create this account, ignore this email.`,
    }).catch(() => undefined);
    await logAudit({ tenantId: tenant.id, userId: user.id, action: 'REGISTER', entityType: 'User', entityId: user.id, after: { email, tenantId: tenant.id } });
    return { tenantId: tenant.id, userId: user.id };
  });
}

/** Marks the signed-in user's email verified via a one-time token (F1.1). */
export async function verifyEmail(token: string): Promise<ActionResult<null>> {
  return run(async () => {
    const rec = await consumeAuthToken(z.string().min(1).parse(token), 'email_verify');
    const user = await db.user.update({
      where: { id: rec.userId },
      data: { emailVerifiedAt: new Date() },
      select: { id: true, tenantId: true },
    });
    await logAudit({ tenantId: user.tenantId, userId: user.id, action: 'VERIFY_EMAIL', entityType: 'User', entityId: user.id });
    return null;
  });
}

/** Emails a password-reset token. Always succeeds silently for unknown emails (F1.1). */
export async function requestPasswordReset(
  input: z.infer<typeof TokenEmailSchema>
): Promise<ActionResult<null>> {
  return run(async () => {
    const { email } = TokenEmailSchema.parse(input);
    const user = await db.user.findUnique({ where: { email: email.toLowerCase() }, select: { id: true, email: true, name: true } });
    if (user) {
      const raw = await issueAuthToken(user.id, 'password_reset', RESET_TTL_MS);
      await sendMail({
        to: user.email,
        subject: 'Reset your Project CMS password',
        text: `Hello ${user.name},\n\nReset your password (valid 1 hour):\n${appUrl(`/reset-password?token=${raw}`)}\n\nIf you did not request this, ignore this email.`,
      }).catch(() => undefined);
    }
    return null;
  });
}

/** Resets a password with a one-time token and invalidates other reset tokens (F1.1). */
export async function resetPassword(
  input: z.infer<typeof ResetPasswordSchema>
): Promise<ActionResult<null>> {
  return run(async () => {
    const data = ResetPasswordSchema.parse(input);
    const rec = await consumeAuthToken(data.token, 'password_reset');
    const passwordHash = await bcrypt.hash(data.password, 12);
    const user = await db.user.update({
      where: { id: rec.userId },
      data: { passwordHash },
      select: { id: true, tenantId: true },
    });
    await db.authToken.updateMany({
      where: { userId: user.id, type: 'password_reset', usedAt: null },
      data: { usedAt: new Date() },
    });
    await logAudit({ tenantId: user.tenantId, userId: user.id, action: 'RESET_PASSWORD', entityType: 'User', entityId: user.id });
    return null;
  });
}

/**
 * Accepts a pending invitation: creates the sub-user and assigns site access
 * from the invitation's permissions (F1.3). Invitations expire after 7 days.
 */
export async function acceptInvitation(
  token: string,
  password: string,
  name?: string
): Promise<ActionResult<{ userId: number }>> {
  return run(async () => {
    const data = AcceptInvitationSchema.parse({ token, password, name });
    const invitation = await db.invitation.findUnique({ where: { token: data.token } });
    if (!invitation || invitation.acceptedAt) throw new ActionError('Invitation not found or already accepted.');
    if (invitation.expiresAt < new Date()) throw new ActionError('This invitation has expired. Ask the account owner to invite you again.');
    const email = invitation.email.toLowerCase();
    if (await db.user.findUnique({ where: { email }, select: { id: true } })) {
      throw new ActionError('An account with this email already exists. Sign in instead.');
    }
    await checkSubUserLimit(invitation.tenantId);
    const perms = (invitation.permissions ?? {}) as { permissions?: Record<string, string>; canPublish?: boolean; preset?: string };
    const passwordHash = await bcrypt.hash(data.password, 12);
    const websiteIds = (invitation.websiteIds as number[] | null) ?? [];
    const user = await db.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email,
          passwordHash,
          name: data.name ?? name ?? email.split('@')[0],
          role: 'SUB_USER',
          status: 'active',
          tenantId: invitation.tenantId,
        },
      });
      for (const websiteId of websiteIds) {
        // Only assign websites that still belong to the inviting tenant.
        const website = await tx.website.findFirst({ where: { id: websiteId, tenantId: invitation.tenantId }, select: { id: true } });
        if (!website) continue;
        await tx.siteAccess.create({
          data: {
            userId: created.id,
            websiteId,
            permissions: (perms.permissions ?? {}) as never,
            canPublish: Boolean(perms.canPublish),
            preset: (perms.preset === 'EDITOR' || perms.preset === 'PUBLISHER' ? perms.preset : 'CUSTOM') as never,
          },
        });
      }
      await tx.invitation.update({ where: { id: invitation.id }, data: { acceptedAt: new Date() } });
      return created;
    });
    await logAudit({
      tenantId: invitation.tenantId, userId: user.id, action: 'ACCEPT_INVITATION', entityType: 'Invitation', entityId: invitation.id,
      after: { userId: user.id, websiteIds },
    });
    return { userId: user.id };
  });
}

/** Updates the signed-in user's display name. */
export async function updateProfile(
  input: z.infer<typeof UpdateProfileSchema>
): Promise<ActionResult<{ id: number; name: string }>> {
  return run(async () => {
    const user = await requireUser();
    const data = UpdateProfileSchema.parse(input);
    const updated = await db.user.update({
      where: { id: user.id },
      data: { ...(data.name ? { name: data.name } : {}) },
      select: { id: true, name: true },
    });
    await logAudit({ tenantId: user.tenantId, userId: user.id, action: 'UPDATE_PROFILE', entityType: 'User', entityId: user.id, after: { name: updated.name } });
    return updated;
  });
}

/**
 * Generates (or regenerates) a 2FA TOTP secret for the given user without
 * enabling 2FA yet — used to show the QR code before the user confirms.
 */
export async function generate2FASecret(
  userId: number
): Promise<ActionResult<{ secret: string; otpauthUrl: string }>> {
  return run(async () => {
    const { userId: id } = UserIdSchema.parse({ userId });
    const user = await requireSelf(id);
    const secret = generateTotpSecret();
    // Persisted but not enabled: enable2FA verifies a live code before switching it on.
    await db.user.update({ where: { id }, data: { twoFactorSecret: secret } });
    await logAudit({ tenantId: user.tenantId, userId: user.id, action: 'GENERATE_2FA_SECRET', entityType: 'User', entityId: id });
    return { secret, otpauthUrl: totpUri(secret, user.email) };
  });
}

/** Enables 2FA after verifying a current TOTP code (F1.2). Call generate2FASecret first. */
export async function enable2FA(
  userId: number,
  code: string
): Promise<ActionResult<null>> {
  return run(async () => {
    const { userId: id, code: totpCode } = Enable2FASchema.parse({ userId, code });
    const user = await requireSelf(id);
    const record = await db.user.findUnique({ where: { id }, select: { twoFactorSecret: true } });
    if (!record?.twoFactorSecret) throw new ActionError('Generate a 2FA secret first.');
    if (!verifyTotp(record.twoFactorSecret, totpCode)) throw new ActionError('That code does not match. Check your authenticator app and try again.');
    await db.user.update({ where: { id }, data: { twoFactorEnabled: true } });
    await logAudit({ tenantId: user.tenantId, userId: user.id, action: 'ENABLE_2FA', entityType: 'User', entityId: id });
    return null;
  });
}

/** Disables 2FA after verifying the current TOTP code (F1.2). */
export async function disable2FA(
  userId: number,
  code: string
): Promise<ActionResult<null>> {
  return run(async () => {
    const { userId: id, code: totpCode } = Disable2FASchema.parse({ userId, code });
    const user = await requireSelf(id);
    const record = await db.user.findUnique({ where: { id }, select: { twoFactorSecret: true, twoFactorEnabled: true } });
    if (!record?.twoFactorEnabled || !record.twoFactorSecret) throw new ActionError('2FA is not enabled.');
    if (!verifyTotp(record.twoFactorSecret, totpCode)) throw new ActionError('That code does not match. 2FA stays on.');
    await db.user.update({ where: { id }, data: { twoFactorEnabled: false, twoFactorSecret: null } });
    await logAudit({ tenantId: user.tenantId, userId: user.id, action: 'DISABLE_2FA', entityType: 'User', entityId: id });
    return null;
  });
}
