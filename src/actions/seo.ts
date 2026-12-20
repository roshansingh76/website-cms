'use server';

import { db } from '@/lib/prisma';
import { Prisma } from '@/generated/prisma';
import { z } from 'zod';
import { logAudit } from '@/lib/audit';
import { run, requireWebsiteAccess, ActionError } from '@/lib/guards';
import type { ActionResult, SeoSettings, Redirect } from '@/types';
import { RedirectType } from '@/types';

// ── Schemas ───────────────────────────────────────────────────────────────────

const WebsiteIdSchema = z.object({ websiteId: z.coerce.number().int().positive().safe() });
const Translatable = z.record(z.string().min(2).max(10), z.string().max(5000));

const UpdateSeoSettingsSchema = z.object({
  siteTitle: Translatable.optional(),
  defaultDescription: Translatable.optional(),
  defaultShareImageId: z.coerce.number().int().positive().safe().nullable().optional(),
  analyticsId: z.string().trim().max(120).optional(),
  searchConsoleCode: z.string().trim().max(500).optional(),
  robotsRules: z.string().max(5000).optional(),
});

const CreateRedirectSchema = z.object({
  fromPath: z.string().trim().min(1).startsWith('/'),
  toPath: z.string().trim().min(1),
  type: z.nativeEnum(RedirectType).default(RedirectType.PERMANENT),
});

const RedirectIdSchema = z.object({ id: z.coerce.number().int().positive().safe() });

// ── Helpers ───────────────────────────────────────────────────────────────────

async function ensureSeoSettings(websiteId: number, tenantId: number, userId: number) {
  const existing = await db.seoSettings.findUnique({ where: { websiteId } });
  if (existing) return existing;
  const website = await db.website.findUnique({ where: { id: websiteId }, select: { name: true, defaultLanguage: true } });
  return db.seoSettings.create({
    data: {
      websiteId,
      tenantId,
      siteTitle: { [website?.defaultLanguage ?? 'en']: website?.name ?? '' },
      defaultDescription: {},
      createdBy: userId,
    },
  });
}

// ── Actions ───────────────────────────────────────────────────────────────────

/** Returns the SEO settings for a website, creating defaults on first read (F12.1). */
export async function getSeoSettings(websiteId: number): Promise<ActionResult<SeoSettings>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ websiteId }).websiteId;
    const { user, website } = await requireWebsiteAccess(wsId, 'seo', 'VIEW');
    return ensureSeoSettings(wsId, website.tenantId, user.id);
  });
}

/** Updates the site-level SEO settings (F12.1/F12.5). */
export async function updateSeoSettings(
  websiteId: number,
  input: z.infer<typeof UpdateSeoSettingsSchema>
): Promise<ActionResult<SeoSettings>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ websiteId }).websiteId;
    const data = UpdateSeoSettingsSchema.parse(input);
    const { user, website } = await requireWebsiteAccess(wsId, 'seo', 'EDIT');
    if (data.defaultShareImageId) {
      const asset = await db.mediaAsset.findFirst({ where: { id: data.defaultShareImageId, websiteId: wsId }, select: { id: true } });
      if (!asset) throw new ActionError('Share image must come from this website\u2019s media library.');
    }
    const before = await ensureSeoSettings(wsId, website.tenantId, user.id);
    const updated = await db.seoSettings.update({
      where: { websiteId: wsId },
      data: {
        ...(data.siteTitle ? { siteTitle: data.siteTitle as Prisma.InputJsonValue } : {}),
        ...(data.defaultDescription ? { defaultDescription: data.defaultDescription as Prisma.InputJsonValue } : {}),
        ...(data.defaultShareImageId !== undefined ? { defaultShareImageId: data.defaultShareImageId } : {}),
        ...(data.analyticsId !== undefined ? { analyticsId: data.analyticsId || null } : {}),
        ...(data.searchConsoleCode !== undefined ? { searchConsoleCode: data.searchConsoleCode || null } : {}),
        ...(data.robotsRules !== undefined ? { robotsRules: data.robotsRules || null } : {}),
      },
    });
    await logAudit({
      tenantId: website.tenantId, userId: user.id, action: 'UPDATE_SEO_SETTINGS', entityType: 'SeoSettings', entityId: updated.id,
      before: { siteTitle: before.siteTitle, analyticsId: before.analyticsId },
      after: { siteTitle: updated.siteTitle, analyticsId: updated.analyticsId },
    });
    return updated;
  });
}

/** Creates a URL redirect for a website (F12.4). */
export async function createRedirect(
  websiteId: number,
  input: z.infer<typeof CreateRedirectSchema>
): Promise<ActionResult<Redirect>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ websiteId }).websiteId;
    const data = CreateRedirectSchema.parse(input);
    const { user, website } = await requireWebsiteAccess(wsId, 'seo', 'EDIT');
    const redirect = await db.redirect.create({
      data: { websiteId: wsId, tenantId: website.tenantId, fromPath: data.fromPath, toPath: data.toPath, type: data.type, createdBy: user.id },
    });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'CREATE_REDIRECT', entityType: 'Redirect', entityId: redirect.id, after: { fromPath: data.fromPath, toPath: data.toPath, type: data.type } });
    return redirect;
  });
}

/** Removes a redirect by id. */
export async function deleteRedirect(id: number): Promise<ActionResult<null>> {
  return run(async () => {
    const redirectId = RedirectIdSchema.parse({ id }).id;
    const existing = await db.redirect.findUnique({ where: { id: redirectId } });
    if (!existing) throw new ActionError('Redirect not found.');
    const { user, website } = await requireWebsiteAccess(existing.websiteId, 'seo', 'EDIT');
    await db.redirect.delete({ where: { id: redirectId } });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'DELETE_REDIRECT', entityType: 'Redirect', entityId: redirectId, before: { fromPath: existing.fromPath, toPath: existing.toPath } });
    return null;
  });
}

/** Lists all redirects for a website (automatic slug-change entries included — F12.4). */
export async function listRedirects(websiteId: number): Promise<ActionResult<Redirect[]>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ websiteId }).websiteId;
    await requireWebsiteAccess(wsId, 'seo', 'VIEW');
    return db.redirect.findMany({ where: { websiteId: wsId }, orderBy: { createdAt: 'desc' } });
  });
}
