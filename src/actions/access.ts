'use server';

import { db } from '@/lib/prisma';
import { z } from 'zod';
import { logAudit } from '@/lib/audit';
import { run, requireClient, ActionError } from '@/lib/guards';
import { checkSubUserLimit } from '@/lib/plan-limits';
import { randomToken } from '@/lib/tokens';
import { sendMail, appUrl } from '@/lib/mailer';
import { MODULE_KEYS, PRESET_PERMISSIONS } from '@/types';
import type { ActionResult, AuditLog } from '@/types';
import type { Invitation, SiteAccess, User } from '@/generated/prisma';

// ── Schemas ───────────────────────────────────────────────────────────────────

const Id = z.coerce.number().int().positive().safe();
const Level = z.enum(['NONE', 'VIEW', 'EDIT']);
const INVITE_TTL_MS = 7 * 24 * 60 * 60_000; // F1.3: invitations expire after 7 days

const InviteSchema = z.object({
  email: z.string().email(),
  websiteIds: z.array(Id).min(1),
  preset: z.enum(['EDITOR', 'PUBLISHER', 'CUSTOM']).default('CUSTOM'),
  /** Required when preset is CUSTOM; presets fill these in on the client but the server re-derives them. */
  permissions: z.record(z.enum(MODULE_KEYS), Level).optional(),
  canPublish: z.boolean().optional(),
});

const UpdateAccessSchema = z.object({
  websiteIds: z.array(Id).default([]),
  permissions: z.record(z.enum(MODULE_KEYS), Level),
  canPublish: z.boolean().default(false),
});

function resolvePermissions(input: z.infer<typeof InviteSchema>) {
  if (input.preset !== 'CUSTOM') {
    // Server decides what a preset means — a client cannot smuggle extra rights into "Editor".
    const preset = PRESET_PERMISSIONS[input.preset];
    return { permissions: preset.permissions, canPublish: preset.canPublish, preset: input.preset };
  }
  const permissions = Object.fromEntries(
    MODULE_KEYS.map((m) => [m, input.permissions?.[m] ?? 'NONE']),
  ) as Record<(typeof MODULE_KEYS)[number], 'NONE' | 'VIEW' | 'EDIT'>;
  return { permissions, canPublish: Boolean(input.canPublish), preset: 'CUSTOM' as const };
}

async function assertWebsitesInTenant(tenantId: number, websiteIds: number[]) {
  const found = await db.website.findMany({ where: { id: { in: websiteIds }, tenantId }, select: { id: true } });
  if (found.length !== new Set(websiteIds).size) throw new ActionError('One of the selected websites does not belong to your account.');
}

// ── Invitations & sub-users (F1.3, F1.4) ─────────────────────────────────────

/** Invites a sub-user by email with per-website module permissions. Owner only. */
export async function inviteSubUser(
  input: z.infer<typeof InviteSchema>
): Promise<ActionResult<Invitation>> {
  return run(async () => {
    const owner = await requireClient();
    const data = InviteSchema.parse(input);
    const email = data.email.toLowerCase();
    if (await db.user.findUnique({ where: { email }, select: { id: true } })) {
      throw new ActionError('That email already has an account. Edit or remove it from the team list instead.');
    }
    await checkSubUserLimit(owner.tenantId);
    await assertWebsitesInTenant(owner.tenantId, data.websiteIds);
    const payload = resolvePermissions(data);
    const invitation = await db.invitation.create({
      data: {
        tenantId: owner.tenantId,
        email,
        websiteIds: data.websiteIds,
        permissions: payload as never,
        token: randomToken(32),
        expiresAt: new Date(Date.now() + INVITE_TTL_MS),
        createdBy: owner.id,
      },
    });
    await sendMail({
      to: email,
      subject: "You've been invited to Project CMS",
      text: `${owner.name} invited you to help with their websites on Project CMS.\n\nAccept your invitation (valid 7 days):\n${appUrl(`/invite/${invitation.token}`)}`,
    }).catch(() => undefined);
    await logAudit({
      tenantId: owner.tenantId, userId: owner.id, action: 'INVITE_SUB_USER', entityType: 'Invitation', entityId: invitation.id,
      after: { email, websiteIds: data.websiteIds, preset: payload.preset, canPublish: payload.canPublish },
    });
    return invitation;
  });
}

/** Pending (and accepted) invitations for the owner's tenant. */
export async function listInvitations(): Promise<ActionResult<Invitation[]>> {
  return run(async () => {
    const owner = await requireClient();
    return db.invitation.findMany({ where: { tenantId: owner.tenantId }, orderBy: { createdAt: 'desc' } });
  });
}

/** Revokes a pending invitation so its token stops working. */
export async function revokeInvitation(id: number): Promise<ActionResult<null>> {
  return run(async () => {
    const owner = await requireClient();
    const { id: invitationId } = z.object({ id: Id }).parse({ id });
    const invitation = await db.invitation.findFirst({ where: { id: invitationId, tenantId: owner.tenantId } });
    if (!invitation) throw new ActionError('Invitation not found.');
    await db.invitation.delete({ where: { id: invitationId } });
    await logAudit({ tenantId: owner.tenantId, userId: owner.id, action: 'REVOKE_INVITATION', entityType: 'Invitation', entityId: invitationId, before: { email: invitation.email } });
    return null;
  });
}

export interface TeamMember extends User {
  siteAccesses: SiteAccess[];
}

/** Sub-users of the owner's tenant, with their per-website access rows. */
export async function listTeamMembers(): Promise<ActionResult<TeamMember[]>> {
  return run(async () => {
    const owner = await requireClient();
    return db.user.findMany({
      where: { tenantId: owner.tenantId, role: 'SUB_USER' },
      include: { siteAccesses: true },
      orderBy: { createdAt: 'asc' },
    });
  });
}

/**
 * Replaces a sub-user's website access. Applies on their next request because
 * guards.ts reloads the user + SiteAccess rows fresh on every request (F1.4).
 */
export async function updateSiteAccess(
  userId: number,
  input: z.infer<typeof UpdateAccessSchema>
): Promise<ActionResult<TeamMember>> {
  return run(async () => {
    const owner = await requireClient();
    const targetId = Id.parse(userId);
    const data = UpdateAccessSchema.parse(input);
    const target = await db.user.findFirst({ where: { id: targetId, tenantId: owner.tenantId, role: 'SUB_USER' }, include: { siteAccesses: true } });
    if (!target) throw new ActionError('Sub-user not found.');
    await assertWebsitesInTenant(owner.tenantId, data.websiteIds);
    const permissions = Object.fromEntries(MODULE_KEYS.map((m) => [m, data.permissions[m] ?? 'NONE']));
    await db.$transaction(async (tx) => {
      await tx.siteAccess.deleteMany({ where: { userId: targetId } });
      for (const websiteId of new Set(data.websiteIds)) {
        await tx.siteAccess.create({
          data: { userId: targetId, websiteId, permissions: permissions as never, canPublish: data.canPublish, preset: 'CUSTOM' },
        });
      }
    });
    await logAudit({
      tenantId: owner.tenantId, userId: owner.id, action: 'UPDATE_SITE_ACCESS', entityType: 'User', entityId: targetId,
      before: { siteAccesses: target.siteAccesses },
      after: { websiteIds: data.websiteIds, permissions, canPublish: data.canPublish },
    });
    return db.user.findUniqueOrThrow({ where: { id: targetId }, include: { siteAccesses: true } });
  });
}

/** Applies an Editor/Publisher preset to a sub-user on the given websites in one call. */
export async function applyAccessPreset(
  userId: number,
  websiteIds: number[],
  preset: 'EDITOR' | 'PUBLISHER'
): Promise<ActionResult<TeamMember>> {
  const p = PRESET_PERMISSIONS[preset];
  return updateSiteAccess(userId, { websiteIds, permissions: p.permissions, canPublish: p.canPublish });
}

/** Removes a sub-user and all of their site access. Owner only. */
export async function removeSubUser(userId: number): Promise<ActionResult<null>> {
  return run(async () => {
    const owner = await requireClient();
    const targetId = Id.parse(userId);
    const target = await db.user.findFirst({ where: { id: targetId, tenantId: owner.tenantId, role: 'SUB_USER' } });
    if (!target) throw new ActionError('Sub-user not found.');
    await db.$transaction([
      db.siteAccess.deleteMany({ where: { userId: targetId } }),
      db.user.delete({ where: { id: targetId } }),
    ]);
    await logAudit({ tenantId: owner.tenantId, userId: owner.id, action: 'REMOVE_SUB_USER', entityType: 'User', entityId: targetId, before: { email: target.email } });
    return null;
  });
}

/** The signed-in tenant's own audit log (Account settings → Audit log tab, F1.5). */
export async function listMyAuditLog(
  filters: { action?: string; page?: number; pageSize?: number } = {}
): Promise<ActionResult<AuditLog[]>> {
  return run(async () => {
    const owner = await requireClient();
    const f = z.object({
      action: z.string().trim().max(100).optional(),
      page: z.coerce.number().int().positive().default(1),
      pageSize: z.coerce.number().int().positive().max(100).default(50),
    }).parse(filters);
    return db.auditLog.findMany({
      where: {
        tenantId: owner.tenantId,
        ...(f.action ? { action: { contains: f.action, mode: 'insensitive' as const } } : {}),
      },
      orderBy: { timestamp: 'desc' },
      skip: (f.page - 1) * f.pageSize,
      take: f.pageSize,
    });
  });
}
