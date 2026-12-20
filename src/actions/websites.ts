'use server';

import { db } from '@/lib/prisma';
import { Prisma } from '@/generated/prisma';
import { z } from 'zod';
import { logAudit } from '@/lib/audit';
import { run, requireClient, requireUser, requireWebsiteAccess, ActionError, numId } from '@/lib/guards';
import { checkWebsiteLimit } from '@/lib/plan-limits';
import type { ActionResult, Website } from '@/types';
import type { Template } from '@/generated/prisma';
import { templateSupportedKeys } from '@/lib/template-supported-sections';
import { generateApiKey } from '@/lib/api-keys';

// ── Schemas ───────────────────────────────────────────────────────────────────

const CreateWebsiteSchema = z.object({
  name: z.string().trim().min(1),
  templateId: z.coerce.number().int().positive().safe(),
  defaultLanguage: z.string().min(2).max(10).default('en'),
  timezone: z.string().trim().min(1).optional(),
});

const UpdateWebsiteSchema = z.object({
  name: z.string().trim().min(1).optional(),
  templateId: z.coerce.number().int().positive().safe().optional(),
  defaultLanguage: z.string().min(2).max(10).optional(),
  timezone: z.string().trim().min(1).optional(),
  siteUrl: z.string().trim().max(300).optional(),
  webhookUrl: z.string().trim().max(500).optional(),
  webhookSecret: z.string().trim().max(200).optional(),
  logoLightId: z.coerce.number().int().positive().safe().nullable().optional(),
  logoDarkId: z.coerce.number().int().positive().safe().nullable().optional(),
  faviconId: z.coerce.number().int().positive().safe().nullable().optional(),
});

const WebsiteIdSchema = z.object({ id: z.coerce.number().int().positive().safe() });

interface DemoSection { key: string; variant?: string; content?: Record<string, unknown> }
interface DemoPage {
  title: Record<string, string>; slug: Record<string, string>;
  isHome?: boolean; isNotFound?: boolean; sections?: DemoSection[];
}

/**
 * Flags sections whose type the website's (new) template does not support:
 * hidden + unsupported, never deleted (F3.2). Returns how many were newly flagged.
 */
async function flagUnsupportedSections(websiteId: number, templateId: number | null, tx?: Prisma.TransactionClient) {
  const client = tx ?? db;
  const template = templateId
    ? await client.template.findUnique({ where: { id: templateId }, select: { supportedSections: true } })
    : null;
  const supported = templateSupportedKeys(template?.supportedSections);
  if (supported === null) {
    // Template declares no section list: treat every type as supported rather than flagging the whole site.
    await client.section.updateMany({ where: { websiteId, unsupported: true }, data: { unsupported: false } });
    return 0;
  }
  const sections = await client.section.findMany({
    where: { websiteId },
    select: { id: true, sectionTypeKey: true, unsupported: true },
  });
  let flagged = 0;
  for (const section of sections) {
    const unsupported = !supported.includes(section.sectionTypeKey);
    if (unsupported && !section.unsupported) flagged++;
    if (unsupported !== section.unsupported) {
      await client.section.update({ where: { id: section.id }, data: { unsupported } });
    }
  }
  return flagged;
}

// REDESIGN v4.0 (Domain & SSL / integrations): normalize the public site URL
// (bare domains get https://), and validate the publish webhook URL.
function normalizeSiteUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : 'https://' + trimmed;
  let url: URL;
  try { url = new URL(withScheme); } catch { throw new ActionError('Enter a valid public site URL, e.g. https://www.example.com'); }
  if (!url.hostname.includes('.') && url.hostname !== 'localhost') {
    throw new ActionError('That domain looks incomplete — include a dot, e.g. example.com');
  }
  const path = url.pathname === '/' ? '' : url.pathname.replace(/\/+$/, '');
  return url.origin + path;
}

function normalizeWebhookUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let url: URL;
  try { url = new URL(trimmed); } catch { throw new ActionError('Webhook URL must be a full URL starting with https://'); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ActionError('Webhook URL must start with http:// or https://');
  }
  return trimmed.replace(/\/+$/, '');
}

async function assertMediaInWebsite(websiteId: number, mediaId: number | null | undefined, label: string) {
  if (!mediaId) return;
  const asset = await db.mediaAsset.findFirst({ where: { id: mediaId, websiteId }, select: { id: true, size: true } });
  if (!asset) throw new ActionError(`${label} must come from this website's media library.`);
  if (asset.size > 2 * 1024 * 1024) throw new ActionError(`The ${label.toLowerCase()} file is over 2 MB (F6.3).`);
}

// ── Actions ───────────────────────────────────────────────────────────────────

/** Creates a website from a template's demo pages (F2.2 wizard). Owner only, plan limit checked. */
export async function createWebsite(
  input: z.infer<typeof CreateWebsiteSchema>
): Promise<ActionResult<Website>> {
  return run(async () => {
    const user = await requireClient();
    const data = CreateWebsiteSchema.parse(input);
    const template = await db.template.findUnique({ where: { id: data.templateId } });
    if (!template || template.status !== 'published') {
      throw new ActionError('Please choose a published template.');
    }
    await checkWebsiteLimit(user.tenantId);

    const supported = template.supportedSections as { demoPages?: DemoPage[] } | null;
    const demoPages = supported?.demoPages ?? [];

    const website = await db.$transaction(async (tx) => {
      const created = await tx.website.create({
        data: {
          tenantId: numId(user.tenantId),
          name: data.name,
          templateId: template.id,
          status: 'DRAFT',
          defaultLanguage: data.defaultLanguage,
          languages: [data.defaultLanguage],
          timezone: data.timezone ?? 'UTC',
          createdBy: numId(user.id),
        },
      });
      const theme = (template.defaultTheme ?? {}) as Record<string, unknown>;
      await tx.theme.create({
        data: {
          websiteId: created.id,
          tenantId: created.tenantId,
          primaryColor: String(theme.primaryColor ?? '#3B82F6'),
          secondaryColor: String(theme.secondaryColor ?? '#1E40AF'),
          accentColor: String(theme.accentColor ?? '#F59E0B'),
          headingFont: String(theme.headingFont ?? 'Inter'),
          bodyFont: String(theme.bodyFont ?? 'Inter'),
          buttonStyle: String(theme.buttonStyle ?? 'rounded'),
          // v5.0 layout possibilities from the template's defaultTheme.
          layoutWidth: String(theme.layoutWidth ?? 'boxed'),
          headerLayout: String(theme.headerLayout ?? 'logo-left'),
          headerSticky: typeof theme.headerSticky === 'boolean' ? theme.headerSticky : true,
          footerLayout: String(theme.footerLayout ?? 'columns'),
          createdBy: numId(user.id),
        },
      });
      await tx.seoSettings.create({
        data: {
          websiteId: created.id,
          tenantId: created.tenantId,
          siteTitle: { [data.defaultLanguage]: data.name },
          defaultDescription: {},
          createdBy: numId(user.id),
        },
      });
      for (const location of ['HEADER', 'FOOTER'] as const) {
        await tx.menu.create({ data: { websiteId: created.id, tenantId: created.tenantId, location, createdBy: numId(user.id) } });
      }
      let order = 0;
      for (const demo of demoPages) {
        const page = await tx.page.create({
          data: {
            websiteId: created.id,
            tenantId: created.tenantId,
            title: demo.title as Prisma.InputJsonValue,
            slug: demo.slug as Prisma.InputJsonValue,
            isHome: Boolean(demo.isHome),
            isNotFound: Boolean(demo.isNotFound),
            showInMenu: true,
            order: order++,
            status: 'DRAFT',
            createdBy: numId(user.id),
          },
        });
        let sectionOrder = 0;
        for (const section of demo.sections ?? []) {
          await tx.section.create({
            data: {
              pageId: page.id,
              websiteId: created.id,
              tenantId: created.tenantId,
              sectionTypeKey: section.key,
              variant: section.variant ?? 'default',
              order: sectionOrder++,
              visible: true,
              content: (section.content ?? {}) as Prisma.InputJsonValue,
              createdBy: numId(user.id),
            },
          });
        }
      }
      return created;
    });

    await logAudit({ tenantId: user.tenantId, userId: user.id, action: 'CREATE_WEBSITE', entityType: 'Website', entityId: website.id, after: { name: website.name, templateId: website.templateId } });
    return website;
  });
}

/**
 * Updates website settings. Changing the template goes through the
 * 'templates' module permission and flags unsupported sections (F3.2);
 * other settings are owner-only (delete/languages/settings, PRD table).
 */
export async function updateWebsite(
  id: number,
  input: z.infer<typeof UpdateWebsiteSchema>
): Promise<ActionResult<Website>> {
  return run(async () => {
    const websiteId = WebsiteIdSchema.parse({ id }).id;
    const data = UpdateWebsiteSchema.parse(input);
    const normalizedSiteUrl = data.siteUrl !== undefined ? normalizeSiteUrl(data.siteUrl) : undefined;
    const normalizedWebhookUrl = data.webhookUrl !== undefined ? normalizeWebhookUrl(data.webhookUrl) : undefined;
    const templateId = data.templateId;
    const current = await db.website.findUnique({ where: { id: websiteId } });
    if (!current) throw new ActionError('Website not found.');

    if (templateId && templateId !== current.templateId) {
      const { user } = await requireWebsiteAccess(websiteId, 'templates', 'EDIT');
      const template = await db.template.findUnique({ where: { id: templateId } });
      if (!template || template.status !== 'published') throw new ActionError('You can only switch to a published template.');
      await assertMediaInWebsite(websiteId, data.logoLightId, 'Logo');
      await assertMediaInWebsite(websiteId, data.logoDarkId, 'Logo');
      await assertMediaInWebsite(websiteId, data.faviconId, 'Favicon');
      const updated = await db.$transaction(async (tx) => {
        const next = await tx.website.update({
          where: { id: websiteId },
          data: {
            ...(data.name ? { name: data.name } : {}),
            templateId,
            ...(data.timezone ? { timezone: data.timezone } : {}),
            ...(normalizedSiteUrl !== undefined ? { siteUrl: normalizedSiteUrl } : {}),
            ...(normalizedWebhookUrl !== undefined ? { webhookUrl: normalizedWebhookUrl } : {}),
            ...(data.webhookSecret !== undefined ? { webhookSecret: data.webhookSecret.trim() || null } : {}),
            ...(data.logoLightId !== undefined ? { logoLightId: data.logoLightId } : {}),
            ...(data.logoDarkId !== undefined ? { logoDarkId: data.logoDarkId } : {}),
            ...(data.faviconId !== undefined ? { faviconId: data.faviconId } : {}),
          },
        });
        const flagged = await flagUnsupportedSections(websiteId, templateId, tx);
        await tx.website.update({
          where: { id: websiteId },
          data: { templateFlags: { flaggedAt: new Date().toISOString(), flagged } as Prisma.InputJsonValue },
        });
        return next;
      });
      await logAudit({
        tenantId: current.tenantId, userId: user.id, action: 'SWITCH_TEMPLATE', entityType: 'Website', entityId: websiteId,
        before: { templateId: current.templateId }, after: { templateId },
      });
      await logAudit({
        tenantId: current.tenantId, userId: user.id, action: 'UPDATE_WEBSITE', entityType: 'Website', entityId: websiteId,
        after: { name: updated.name },
      });
      return updated;
    }

    const { user } = await requireWebsiteAccess(websiteId, null, 'VIEW');
    if (user.role !== 'CLIENT') throw new ActionError('Only the account owner can change website settings.');
    await assertMediaInWebsite(websiteId, data.logoLightId, 'Logo');
    await assertMediaInWebsite(websiteId, data.logoDarkId, 'Logo');
    await assertMediaInWebsite(websiteId, data.faviconId, 'Favicon');
    const updated = await db.website.update({
      where: { id: websiteId },
      data: {
        ...(data.name ? { name: data.name } : {}),
        ...(data.defaultLanguage ? { defaultLanguage: data.defaultLanguage } : {}),
        ...(data.timezone ? { timezone: data.timezone } : {}),
        ...(normalizedSiteUrl !== undefined ? { siteUrl: normalizedSiteUrl } : {}),
            ...(normalizedWebhookUrl !== undefined ? { webhookUrl: normalizedWebhookUrl } : {}),
            ...(data.webhookSecret !== undefined ? { webhookSecret: data.webhookSecret.trim() || null } : {}),
        ...(data.logoLightId !== undefined ? { logoLightId: data.logoLightId } : {}),
        ...(data.logoDarkId !== undefined ? { logoDarkId: data.logoDarkId } : {}),
        ...(data.faviconId !== undefined ? { faviconId: data.faviconId } : {}),
      },
    });
    await logAudit({
      tenantId: current.tenantId, userId: user.id, action: 'UPDATE_WEBSITE', entityType: 'Website', entityId: websiteId,
      before: { name: current.name, timezone: current.timezone }, after: { name: updated.name, timezone: updated.timezone },
    });
    return updated;
  });
}

/**
 * Cloning a DB row spreads Prisma JsonValue fields (which may be null) into
 * create inputs, which require InputJsonValue instead. JSON null becomes
 * Prisma.JsonNull for required fields and Prisma.DbNull for optional ones.
 */
function jsonInput(value: Prisma.JsonValue): Prisma.InputJsonValue {
  return (value === null ? Prisma.JsonNull : value) as unknown as Prisma.InputJsonValue;
}
function nullableJsonInput(value: Prisma.JsonValue | null): Prisma.InputJsonValue {
  return (value === null ? Prisma.DbNull : value) as unknown as Prisma.InputJsonValue;
}

/** Deep-copies a website: pages, sections, theme, SEO, menus, media rows, taxonomies, locations, forms (F2.3). */
export async function duplicateWebsite(id: number): Promise<ActionResult<Website>> {
  return run(async () => {
    const websiteId = WebsiteIdSchema.parse({ id }).id;
    const { user } = await requireWebsiteAccess(websiteId, null, 'VIEW');
    if (user.role !== 'CLIENT') throw new ActionError('Only the account owner can duplicate a website.');
    const source = await db.website.findUniqueOrThrow({ where: { id: websiteId } });
    await checkWebsiteLimit(source.tenantId);

    const copy = await db.$transaction(async (tx) => {
      const created = await tx.website.create({
        data: {
          tenantId: source.tenantId,
          name: `${source.name} (copy)`,
          templateId: source.templateId,
          status: 'DRAFT',
          defaultLanguage: source.defaultLanguage,
          languages: jsonInput(source.languages),
          timezone: source.timezone,
          siteUrl: source.siteUrl,
          createdBy: numId(user.id),
        },
      });
      const pageIdMap = new Map<number, number>();
      const sourcePages = await tx.page.findMany({ where: { websiteId }, orderBy: { order: 'asc' } });
      for (const page of sourcePages) {
        const { id: _oldId, ...rest } = page;
        const cloned = await tx.page.create({
          data: {
            ...rest,
            title: jsonInput(rest.title),
            slug: jsonInput(rest.slug),
            seoTitle: nullableJsonInput(rest.seoTitle),
            seoDescription: nullableJsonInput(rest.seoDescription),
            websiteId: created.id, isHome: false, status: 'DRAFT', createdBy: numId(user.id),
          },
        });
        pageIdMap.set(page.id, cloned.id);
      }
      for (const page of sourcePages) {
        if (page.parentPageId) {
          await tx.page.update({ where: { id: pageIdMap.get(page.id)! }, data: { parentPageId: pageIdMap.get(page.parentPageId) ?? null } });
        }
      }
      const sourceSections = await tx.section.findMany({ where: { websiteId }, orderBy: { order: 'asc' } });
      // v7.1: ONE createMany for all sections (was one INSERT per section —
      // hundreds of sequential round-trips inside the duplicate transaction).
      if (sourceSections.length) {
        await tx.section.createMany({
          data: sourceSections.map((section) => {
            const { id: _oldId, ...rest } = section;
            return { ...rest, content: jsonInput(rest.content), websiteId: created.id, pageId: pageIdMap.get(section.pageId)!, createdBy: numId(user.id) };
          }),
        });
      }
      const sourceTheme = await tx.theme.findUnique({ where: { websiteId } });
      if (sourceTheme) {
        const { id: _oldId, ...rest } = sourceTheme;
        await tx.theme.create({ data: { ...rest, websiteId: created.id, createdBy: numId(user.id) } });
      }
      const sourceSeo = await tx.seoSettings.findUnique({ where: { websiteId } });
      if (sourceSeo) {
        const { id: _oldId, ...rest } = sourceSeo;
        await tx.seoSettings.create({
          data: {
            ...rest,
            siteTitle: jsonInput(rest.siteTitle),
            defaultDescription: jsonInput(rest.defaultDescription),
            websiteId: created.id, createdBy: numId(user.id),
          },
        });
      }
      const menuIdMap = new Map<number, number>();
      for (const menu of await tx.menu.findMany({ where: { websiteId } })) {
        const { id: _oldId, ...rest } = menu;
        const cloned = await tx.menu.create({ data: { ...rest, websiteId: created.id, createdBy: numId(user.id) } });
        menuIdMap.set(menu.id, cloned.id);
      }
      const sourceItems = await tx.menuItem.findMany({ where: { menuId: { in: [...menuIdMap.keys()] } }, orderBy: { order: 'asc' } });
      const itemIdMap = new Map<number, number>();
      for (const item of sourceItems) {
        const { id: _oldId, ...rest } = item;
        const cloned = await tx.menuItem.create({
          data: { ...rest, label: jsonInput(rest.label), menuId: menuIdMap.get(item.menuId)!, targetId: item.targetId ? (pageIdMap.get(item.targetId) ?? item.targetId) : null, parentItemId: null, createdBy: numId(user.id) },
        });
        itemIdMap.set(item.id, cloned.id);
      }
      for (const item of sourceItems) {
        if (item.parentItemId) await tx.menuItem.update({ where: { id: itemIdMap.get(item.id)! }, data: { parentItemId: itemIdMap.get(item.parentItemId) ?? null } });
      }
      // v7.1: batched createMany; parentFolderId flattened to null (assets
      // already copy folderless) — the old copy pointed the new site's
      // folders at the SOURCE site's folder ids.
      const sourceFolders = await tx.mediaFolder.findMany({ where: { websiteId } });
      if (sourceFolders.length) {
        await tx.mediaFolder.createMany({
          data: sourceFolders.map((folder) => {
            const { id: _oldId, ...rest } = folder;
            return { ...rest, parentFolderId: null, websiteId: created.id, createdBy: numId(user.id) };
          }),
        });
      }
      const sourceAssets = await tx.mediaAsset.findMany({ where: { websiteId } });
      if (sourceAssets.length) {
        await tx.mediaAsset.createMany({
          data: sourceAssets.map((asset) => {
            const { id: _oldId, ...rest } = asset;
            return {
              ...rest,
              altText: nullableJsonInput(rest.altText),
              variants: nullableJsonInput(rest.variants),
              websiteId: created.id, folderId: null, createdBy: numId(user.id),
            };
          }),
        });
      }
      const sourceLocations = await tx.location.findMany({ where: { websiteId } });
      if (sourceLocations.length) {
        await tx.location.createMany({
          data: sourceLocations.map((location) => {
            const { id: _oldId, ...rest } = location;
            return {
              ...rest,
              name: jsonInput(rest.name),
              address: jsonInput(rest.address),
              phones: jsonInput(rest.phones),
              emails: jsonInput(rest.emails),
              openingHours: nullableJsonInput(rest.openingHours),
              websiteId: created.id, createdBy: numId(user.id),
            };
          }),
        });
      }
      const sourceForms = await tx.form.findMany({ where: { websiteId } });
      if (sourceForms.length) {
        await tx.form.createMany({
          data: sourceForms.map((form) => {
            const { id: _oldId, ...rest } = form;
            return {
              ...rest,
              fields: jsonInput(rest.fields),
              notifyEmails: jsonInput(rest.notifyEmails),
              successMessage: jsonInput(rest.successMessage),
              websiteId: created.id, redirectPageId: form.redirectPageId ? (pageIdMap.get(form.redirectPageId) ?? null) : null, createdBy: numId(user.id),
            };
          }),
        });
      }
      for (const category of await tx.category.findMany({ where: { websiteId } })) {
        const { id: _oldId, ...rest } = category;
        await tx.category.create({
          data: { ...rest, name: jsonInput(rest.name), slug: jsonInput(rest.slug), websiteId: created.id, createdBy: numId(user.id) },
        });
      }
      for (const tag of await tx.tag.findMany({ where: { websiteId } })) {
        const { id: _oldId, ...rest } = tag;
        await tx.tag.create({
          data: { ...rest, name: jsonInput(rest.name), slug: jsonInput(rest.slug), websiteId: created.id, createdBy: numId(user.id) },
        });
      }
      return created;
    });

    await logAudit({ tenantId: source.tenantId, userId: user.id, action: 'DUPLICATE_WEBSITE', entityType: 'Website', entityId: copy.id, after: { from: websiteId } });
    return copy;
  });
}

/** Marks a website as ARCHIVED (soft-delete, restorable — F2.3). Owner only. */
export async function archiveWebsite(id: number): Promise<ActionResult<null>> {
  return setWebsiteStatus(id, 'ARCHIVED', 'ARCHIVE_WEBSITE');
}

/** Restores an archived website to its pre-archive status (F2.3). Owner only. */
export async function restoreWebsite(id: number): Promise<ActionResult<null>> {
  return run(async () => {
    const websiteId = WebsiteIdSchema.parse({ id }).id;
    const { user, website } = await requireWebsiteAccess(websiteId, null, 'VIEW');
    if (user.role !== 'CLIENT') throw new ActionError('Only the account owner can restore a website.');
    if (website.status !== 'ARCHIVED') throw new ActionError('This website is not archived.');
    const restored = website.previousStatus && website.previousStatus !== 'ARCHIVED' ? website.previousStatus : 'DRAFT';
    await db.website.update({ where: { id: websiteId }, data: { status: restored, previousStatus: null } });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'RESTORE_WEBSITE', entityType: 'Website', entityId: websiteId, before: { status: 'ARCHIVED' }, after: { status: restored } });
    return null;
  });
}

async function setWebsiteStatus(id: number, status: 'ARCHIVED', action: string): Promise<ActionResult<null>> {
  return run(async () => {
    const websiteId = WebsiteIdSchema.parse({ id }).id;
    const { user, website } = await requireWebsiteAccess(websiteId, null, 'VIEW');
    if (user.role !== 'CLIENT') throw new ActionError('Only the account owner can archive a website.');
    await db.website.update({ where: { id: websiteId }, data: { status, previousStatus: website.status } });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action, entityType: 'Website', entityId: websiteId, before: { status: website.status }, after: { status } });
    return null;
  });
}

/** Permanently deletes a website and all its content (explicit cascade; no DB onDelete on most relations). Owner only. */
export async function deleteWebsite(id: number): Promise<ActionResult<null>> {
  return run(async () => {
    const websiteId = WebsiteIdSchema.parse({ id }).id;
    const { user, website } = await requireWebsiteAccess(websiteId, null, 'VIEW');
    if (user.role !== 'CLIENT') throw new ActionError('Only the account owner can delete a website.');
    await db.$transaction(async (tx) => {
      const formIds = (await tx.form.findMany({ where: { websiteId }, select: { id: true } })).map((f) => f.id);
      await tx.formSubmission.deleteMany({ where: { formId: { in: formIds } } });
      await tx.pageLock.deleteMany({ where: { page: { websiteId } } });
      await tx.section.deleteMany({ where: { websiteId } });
      await tx.savedSection.deleteMany({ where: { websiteId } });
      await tx.page.deleteMany({ where: { websiteId } });
      await tx.menuItem.deleteMany({ where: { menu: { websiteId } } });
      await tx.menu.deleteMany({ where: { websiteId } });
      await tx.postCategory.deleteMany({ where: { post: { websiteId } } });
      await tx.postTag.deleteMany({ where: { post: { websiteId } } });
      await tx.post.deleteMany({ where: { websiteId } });
      await tx.category.deleteMany({ where: { websiteId } });
      await tx.tag.deleteMany({ where: { websiteId } });
      // Null logo/favicon references on the website itself before deleting assets.
      await tx.website.update({ where: { id: websiteId }, data: { logoLightId: null, logoDarkId: null, faviconId: null } });
      await tx.seoSettings.deleteMany({ where: { websiteId } });
      await tx.mediaAsset.deleteMany({ where: { websiteId } });
      await tx.mediaFolder.deleteMany({ where: { websiteId } });
      await tx.location.deleteMany({ where: { websiteId } });
      await tx.form.deleteMany({ where: { websiteId } });
      await tx.theme.deleteMany({ where: { websiteId } });
      await tx.redirect.deleteMany({ where: { websiteId } });
      await tx.publishVersion.deleteMany({ where: { websiteId } });
      await tx.scheduledPublish.deleteMany({ where: { websiteId } });
      await tx.previewLink.deleteMany({ where: { websiteId } });
      await tx.apiKey.deleteMany({ where: { websiteId } });
      await tx.webhookDelivery.deleteMany({ where: { websiteId } });
      await tx.siteAccess.deleteMany({ where: { websiteId } });
      await tx.pageTemplate.deleteMany({ where: { websiteId } });
      await tx.website.delete({ where: { id: websiteId } });
    });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'DELETE_WEBSITE', entityType: 'Website', entityId: websiteId, before: { name: website.name } });
    return null;
  });
}

/** Lists the signed-in user's websites (non-archived unless `includeArchived`). Super Admins see all, read-only. */
export async function listWebsites(includeArchived = false): Promise<ActionResult<Website[]>> {
  return run(async () => {
    const user = await requireUser();
    // v7.1: explicit scalar select — a list response must never ship
    // webhookSecret to the browser — plus a hard cap against unbounded pulls.
    const select = { id: true, tenantId: true, name: true, templateId: true, status: true, defaultLanguage: true, languages: true, timezone: true, logoDarkId: true, logoLightId: true, faviconId: true, siteUrl: true, webhookUrl: true, previousStatus: true, templateFlags: true, createdAt: true, updatedAt: true, createdBy: true, template: { select: { name: true } } } as const;
    if (user.role === 'SUPER_ADMIN') {
      return (await db.website.findMany({
        where: includeArchived ? {} : { status: { not: 'ARCHIVED' } },
        orderBy: { updatedAt: 'desc' },
        select,
        take: 500,
      })) as unknown as Website[];
    }
    if (user.role === 'CLIENT') {
      return (await db.website.findMany({
        where: { tenantId: numId(user.tenantId!), ...(includeArchived ? {} : { status: { not: 'ARCHIVED' } }) },
        orderBy: { updatedAt: 'desc' },
        select,
        take: 500,
      })) as unknown as Website[];
    }
    const accesses = await db.siteAccess.findMany({ where: { userId: user.id }, select: { websiteId: true } });
    return (await db.website.findMany({
      where: { id: { in: accesses.map((a) => a.websiteId) }, ...(includeArchived ? {} : { status: { not: 'ARCHIVED' } }) },
      orderBy: { updatedAt: 'desc' },
      select,
      take: 500,
    })) as unknown as Website[];
  });
}

/** Returns a single website by id, checking tenant/access (Super Admin: read-only support view, audited by callers). */
export async function getWebsite(id: number): Promise<ActionResult<Website>> {
  return run(async () => {
    const websiteId = WebsiteIdSchema.parse({ id }).id;
    const { website } = await requireWebsiteAccess(websiteId, null, 'VIEW');
    return website;
  });
}

/** Published templates available in the website creation picker. */
export async function listPublishedTemplates(): Promise<ActionResult<Template[]>> {
  return run(() =>
    db.template.findMany({
      where: { status: 'published' },
      orderBy: { name: 'asc' },
    })
  );
}

// ── REDESIGN v4.0: headless API keys (external-domain sites) ────────────────
// The ApiKey model + hash validation (lib/headless.ts) existed, but there was
// no way to create/list/revoke a key in the UI. Owner-only, like settings.

export interface CreatedApiKey {
  id: number;
  name: string;
  prefix: string;
  key: string;
  createdAt: Date;
}

export interface ApiKeySummary {
  id: number;
  name: string;
  prefix: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
}

/** Creates a headless API key. The raw key is returned ONCE — only its hash is stored. */
export async function createApiKey(websiteId: number, name?: string): Promise<ActionResult<CreatedApiKey>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ id: websiteId }).id;
    const { user, website } = await requireWebsiteAccess(wsId, null, 'VIEW');
    if (user.role !== 'CLIENT') throw new ActionError('Only the account owner can manage API keys.');
    const keyName = (name ?? '').trim().slice(0, 80) || 'External site';
    const generated = generateApiKey();
    const record = await db.apiKey.create({
      data: { websiteId: wsId, tenantId: website.tenantId, name: keyName, keyPrefix: generated.prefix, keyHash: generated.hash, createdBy: user.id },
    });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'CREATE_API_KEY', entityType: 'ApiKey', entityId: record.id, after: { name: keyName, prefix: generated.prefix } });
    return { id: record.id, name: record.name, prefix: record.keyPrefix, key: generated.raw, createdAt: record.createdAt };
  });
}

/** Lists API key summaries (prefix only — hashes are never exposed). */
export async function listApiKeys(websiteId: number): Promise<ActionResult<ApiKeySummary[]>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ id: websiteId }).id;
    await requireWebsiteAccess(wsId, null, 'VIEW');
    const rows = await db.apiKey.findMany({
      where: { websiteId: wsId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, name: true, keyPrefix: true, createdAt: true, lastUsedAt: true, revokedAt: true },
    });
    return rows.map((r) => ({ id: r.id, name: r.name, prefix: r.keyPrefix, createdAt: r.createdAt, lastUsedAt: r.lastUsedAt, revokedAt: r.revokedAt }));
  });
}

/** Revokes an API key (external sites using it lose API access immediately). Owner only. */
export async function revokeApiKey(websiteId: number, keyId: number): Promise<ActionResult<null>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ id: websiteId }).id;
    const id = z.coerce.number().int().positive().safe().parse(keyId);
    const { user, website } = await requireWebsiteAccess(wsId, null, 'VIEW');
    if (user.role !== 'CLIENT') throw new ActionError('Only the account owner can manage API keys.');
    const existing = await db.apiKey.findFirst({ where: { id, websiteId: wsId }, select: { id: true } });
    if (!existing) throw new ActionError('API key not found.');
    await db.apiKey.update({ where: { id }, data: { revokedAt: new Date() } });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'REVOKE_API_KEY', entityType: 'ApiKey', entityId: id });
    return null;
  });
}
