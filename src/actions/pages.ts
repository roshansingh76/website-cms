'use server';

import { db } from '@/lib/prisma';
import { Prisma } from '@/generated/prisma';
import { z } from 'zod';
import { logAudit } from '@/lib/audit';
import { run, requireWebsiteAccess, ActionError } from '@/lib/guards';
import { checkPageLimit } from '@/lib/plan-limits';
import { slugify, uniqueSlug } from '@/lib/slug';
import { tr, websiteLanguages } from '@/lib/i18n';
import type { ActionResult, Page } from '@/types';

// ── Schemas ───────────────────────────────────────────────────────────────────

const Translatable = z.record(z.string().min(2).max(10), z.string().max(5000));

const CreatePageSchema = z.object({
  title: Translatable,
  slug: Translatable.optional(),
  parentPageId: z.coerce.number().int().positive().safe().nullable().optional(),
  pageTemplateId: z.coerce.number().int().positive().safe().nullable().optional(),
  /** Sections to seed from a PageTemplate JSON: [{key, variant, content}] — takes precedence over pageTemplateId. */
  seedSections: z.array(z.object({
    key: z.string().min(1),
    variant: z.string().optional(),
    content: z.record(z.unknown()).optional(),
  })).optional(),
  isHome: z.boolean().default(false),
  isNotFound: z.boolean().default(false),
  showInMenu: z.boolean().default(true),
  order: z.number().int().nonnegative().default(0),
  /** F7.4: offer the new page for the header menu (the UI asks; the action adds it when true). */
  addToHeaderMenu: z.boolean().default(false),
  seoTitle: Translatable.optional(),
  seoDescription: Translatable.optional(),
  seoImage: z.string().max(1000).nullable().optional(),
  noIndex: z.boolean().optional(),
});

const UpdatePageSchema = z.object({
  title: Translatable.optional(),
  slug: Translatable.optional(),
  parentPageId: z.coerce.number().int().positive().safe().nullable().optional(),
  isHome: z.boolean().optional(),
  showInMenu: z.boolean().optional(),
  order: z.number().int().nonnegative().optional(),
  status: z.enum(['DRAFT', 'PUBLISHED']).optional(),
  seoTitle: Translatable.optional(),
  seoDescription: Translatable.optional(),
  seoImage: z.string().max(1000).nullable().optional(),
  noIndex: z.boolean().optional(),
});

const WebsiteIdSchema = z.object({ websiteId: z.coerce.number().int().positive().safe() });
const PageIdSchema = z.object({ id: z.coerce.number().int().positive().safe() });

const ReorderPagesSchema = z.object({
  websiteId: z.coerce.number().int().positive().safe(),
  pageIds: z.array(z.coerce.number().int().positive().safe()),
});

// ── Helpers ───────────────────────────────────────────────────────────────────

interface SectionSeed { key: string; variant?: string; content?: Record<string, unknown> }

async function loadPage(id: number) {
  const page = await db.page.findUnique({ where: { id: PageIdSchema.parse({ id }).id } });
  if (!page) throw new ActionError('Page not found.');
  return page;
}

/** Per-language unique slugs within the website (F5.4). Missing languages fall back to the title. */
async function resolveSlugs(
  websiteId: number,
  languages: string[],
  defaultLanguage: string,
  input: Record<string, string>,
  title: Record<string, string>,
  excludePageId?: number,
) {
  const slug: Record<string, string> = {};
  for (const lang of languages) {
    const base = slugify(input[lang] || slugify(tr(title, lang, defaultLanguage)) || 'page');
    slug[lang] = await uniqueSlug(base, async (candidate) => {
      const pages = await db.page.findMany({ where: { websiteId }, select: { id: true, slug: true } });
      return pages.some((p) => p.id !== excludePageId && tr(p.slug, lang, defaultLanguage) === candidate);
    });
  }
  return slug;
}

function fullPath(opts: {
  slug: Record<string, string>; parentSlug?: Record<string, string> | null; isHome: boolean; lang: string; defaultLanguage: string;
}) {
  const { slug, parentSlug, isHome, lang, defaultLanguage } = opts;
  if (isHome) return lang === defaultLanguage ? '/' : `/${lang}/`;
  const own = tr(slug, lang, defaultLanguage);
  const parent = parentSlug ? tr(parentSlug, lang, defaultLanguage) : '';
  const joined = [parent, own].filter(Boolean).join('/');
  return `${lang === defaultLanguage ? '' : `/${lang}`}/${joined}`;
}

async function assertNoParentCycle(pageId: number | undefined, parentPageId: number | null | undefined, websiteId: number) {
  if (!parentPageId) return;
  const parent = await db.page.findFirst({ where: { id: parentPageId, websiteId }, select: { id: true, parentPageId: true } });
  if (!parent) throw new ActionError('Parent page not found.');
  if (!pageId) return;
  if (parentPageId === pageId) throw new ActionError('A page cannot be its own parent.');
  const seen = new Set<number>();
  let cursor: number | null | undefined = parent.parentPageId;
  while (cursor) {
    if (cursor === pageId) throw new ActionError('That parent would create a cycle.');
    if (seen.has(cursor)) break;
    seen.add(cursor);
    const next: { parentPageId: number | null } | null = await db.page.findUnique({ where: { id: cursor }, select: { parentPageId: true } });
    cursor = next?.parentPageId;
  }
}

// ── Actions ───────────────────────────────────────────────────────────────────

/** Creates a new page inside a website, checking the plan page limit (F5.1–F5.4). */
export async function createPage(
  websiteId: number,
  input: z.input<typeof CreatePageSchema>
): Promise<ActionResult<Page>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ websiteId }).websiteId;
    const data = CreatePageSchema.parse(input);
    const { user, website } = await requireWebsiteAccess(wsId, 'pages', 'EDIT');
    await checkPageLimit(wsId);
    const languages = websiteLanguages(website.languages, website.defaultLanguage);
    const slug = await resolveSlugs(wsId, languages, website.defaultLanguage, data.slug ?? {}, data.title);
    await assertNoParentCycle(undefined, data.parentPageId, wsId);

    let seedSections: SectionSeed[] = data.seedSections ?? [];
    if (!data.seedSections && data.pageTemplateId) {
      const tpl = await db.pageTemplate.findFirst({
        where: { id: data.pageTemplateId, OR: [{ websiteId: wsId }, { websiteId: null }] },
      });
      if (tpl) seedSections = Array.isArray(tpl.sections) ? tpl.sections as unknown as SectionSeed[] : [];
    }

    const page = await db.$transaction(async (tx) => {
      if (data.isHome) {
        await tx.page.updateMany({ where: { websiteId: wsId, isHome: true }, data: { isHome: false } });
      }
      const created = await tx.page.create({
        data: {
          websiteId: wsId,
          tenantId: website.tenantId,
          title: data.title as Prisma.InputJsonValue,
          slug: slug as Prisma.InputJsonValue,
          parentPageId: data.parentPageId ?? null,
          pageTemplateId: data.pageTemplateId ?? null,
          isHome: data.isHome,
          isNotFound: data.isNotFound,
          showInMenu: data.showInMenu,
          order: data.order,
          status: 'DRAFT',
          ...(data.seoTitle ? { seoTitle: data.seoTitle as Prisma.InputJsonValue } : {}),
          ...(data.seoDescription ? { seoDescription: data.seoDescription as Prisma.InputJsonValue } : {}),
          ...(data.seoImage !== undefined ? { seoImage: data.seoImage } : {}),
          ...(data.noIndex !== undefined ? { noIndex: data.noIndex } : {}),
          createdBy: user.id,
        },
      });
      let order = 0;
      for (const section of seedSections) {
        await tx.section.create({
          data: {
            pageId: created.id,
            websiteId: wsId,
            tenantId: website.tenantId,
            sectionTypeKey: section.key,
            variant: section.variant ?? 'default',
            order: order++,
            visible: true,
            content: (section.content ?? {}) as Prisma.InputJsonValue,
            createdBy: user.id,
          },
        });
      }
      if (data.addToHeaderMenu && data.showInMenu) {
        let menu = await tx.menu.findFirst({ where: { websiteId: wsId, location: 'HEADER' } });
        if (!menu) menu = await tx.menu.create({ data: { websiteId: wsId, tenantId: website.tenantId, location: 'HEADER', createdBy: user.id } });
        const count = await tx.menuItem.count({ where: { menuId: menu.id } });
        await tx.menuItem.create({
          data: {
            menuId: menu.id,
            tenantId: website.tenantId,
            label: data.title as Prisma.InputJsonValue,
            linkType: 'PAGE',
            targetId: created.id,
            order: count,
            createdBy: user.id,
          },
        });
      }
      return created;
    });

    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'CREATE_PAGE', entityType: 'Page', entityId: page.id, after: { title: data.title, slug, parentPageId: data.parentPageId ?? null } });
    return page;
  });
}

/** Updates a page. Slug changes create automatic 301 redirects (F5.4); setting home unsets the old one. */
export async function updatePage(
  id: number,
  input: z.infer<typeof UpdatePageSchema>
): Promise<ActionResult<Page>> {
  return run(async () => {
    const pageId = PageIdSchema.parse({ id }).id;
    const data = UpdatePageSchema.parse(input);
    const existing = await loadPage(pageId);
    const { user, website } = await requireWebsiteAccess(existing.websiteId, 'pages', 'EDIT');
    const languages = websiteLanguages(website.languages, website.defaultLanguage);

    let slug: Record<string, string> | undefined;
    if (data.slug) {
      slug = await resolveSlugs(existing.websiteId, languages, website.defaultLanguage, data.slug, (data.title ?? existing.title) as Record<string, string>, pageId);
    }
    await assertNoParentCycle(pageId, data.parentPageId, existing.websiteId);

    const updated = await db.$transaction(async (tx) => {
      if (data.isHome) {
        await tx.page.updateMany({ where: { websiteId: existing.websiteId, isHome: true, id: { not: pageId } }, data: { isHome: false } });
      }
      const next = await tx.page.update({
        where: { id: pageId },
        data: {
          ...(data.title ? { title: data.title as Prisma.InputJsonValue } : {}),
          ...(slug ? { slug: slug as Prisma.InputJsonValue } : {}),
          ...(data.parentPageId !== undefined ? { parentPageId: data.parentPageId } : {}),
          ...(data.isHome !== undefined ? { isHome: data.isHome } : {}),
          ...(data.showInMenu !== undefined ? { showInMenu: data.showInMenu } : {}),
          ...(data.order !== undefined ? { order: data.order } : {}),
          ...(data.status ? { status: data.status } : {}),
          ...(data.seoTitle ? { seoTitle: data.seoTitle as Prisma.InputJsonValue } : {}),
          ...(data.seoDescription ? { seoDescription: data.seoDescription as Prisma.InputJsonValue } : {}),
          ...(data.seoImage !== undefined ? { seoImage: data.seoImage } : {}),
          ...(data.noIndex !== undefined ? { noIndex: data.noIndex } : {}),
        },
      });
      // F5.4: every language whose slug actually changed gets a 301 from the old full path.
      if (slug && !existing.isHome) {
        const parent = existing.parentPageId
          ? await tx.page.findUnique({ where: { id: existing.parentPageId }, select: { slug: true } })
          : null;
        for (const lang of languages) {
          const oldSlug = tr(existing.slug, lang, website.defaultLanguage);
          if (oldSlug && oldSlug !== slug[lang]) {
            const fromPath = fullPath({ slug: existing.slug as Record<string, string>, parentSlug: parent?.slug as Record<string, string> | undefined, isHome: false, lang, defaultLanguage: website.defaultLanguage });
            const toPath = fullPath({ slug, parentSlug: parent?.slug as Record<string, string> | undefined, isHome: false, lang, defaultLanguage: website.defaultLanguage });
            await tx.redirect.create({
              data: { websiteId: existing.websiteId, tenantId: website.tenantId, fromPath, toPath, type: 'PERMANENT', createdBy: user.id },
            });
          }
        }
      }
      return next;
    });

    await logAudit({
      tenantId: website.tenantId, userId: user.id, action: 'UPDATE_PAGE', entityType: 'Page', entityId: pageId,
      before: { title: existing.title, slug: existing.slug },
      after: { title: updated.title, slug: updated.slug },
    });
    return updated;
  });
}

/**
 * Deletes a page and its sections. Menu items pointing at the page are removed
 * (the UI lists them and warns first — F7.5). Children are re-parented to the top level.
 */
export async function deletePage(id: number): Promise<ActionResult<null>> {
  return run(async () => {
    const pageId = PageIdSchema.parse({ id }).id;
    const existing = await loadPage(pageId);
    const { user, website } = await requireWebsiteAccess(existing.websiteId, 'pages', 'EDIT');
    if (existing.isNotFound) throw new ActionError('The 404 page cannot be deleted.');
    await db.$transaction(async (tx) => {
      await tx.menuItem.deleteMany({ where: { linkType: 'PAGE', targetId: pageId, tenantId: website.tenantId } });
      await tx.page.updateMany({ where: { parentPageId: pageId }, data: { parentPageId: null } });
      await tx.pageLock.deleteMany({ where: { pageId } }).catch(() => undefined);
      await tx.section.deleteMany({ where: { pageId } });
      await tx.page.delete({ where: { id: pageId } });
    });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'DELETE_PAGE', entityType: 'Page', entityId: pageId, before: { title: existing.title, slug: existing.slug } });
    return null;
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

/** Duplicates a page with all its sections (F5.1). */
export async function duplicatePage(id: number): Promise<ActionResult<Page>> {
  return run(async () => {
    const pageId = PageIdSchema.parse({ id }).id;
    const existing = await loadPage(pageId);
    const { user, website } = await requireWebsiteAccess(existing.websiteId, 'pages', 'EDIT');
    await checkPageLimit(existing.websiteId);
    const languages = websiteLanguages(website.languages, website.defaultLanguage);
    const slug: Record<string, string> = {};
    for (const lang of languages) {
      const base = `${tr(existing.slug, lang, website.defaultLanguage)}-copy`;
      slug[lang] = await uniqueSlug(base, async (candidate) =>
        (await db.page.findMany({ where: { websiteId: existing.websiteId }, select: { slug: true } }))
          .some((p) => tr(p.slug, lang, website.defaultLanguage) === candidate),
      );
    }
    const copy = await db.$transaction(async (tx) => {
      const { id: _oldId, ...rest } = existing;
      const created = await tx.page.create({
        data: {
          ...rest,
          title: jsonInput(rest.title),
          seoTitle: nullableJsonInput(rest.seoTitle),
          seoDescription: nullableJsonInput(rest.seoDescription),
          slug: slug as Prisma.InputJsonValue, isHome: false, status: 'DRAFT', createdBy: user.id,
        },
      });
      const sections = await tx.section.findMany({ where: { pageId }, orderBy: { order: 'asc' } });
      for (const section of sections) {
        const { id: _oldId2, ...srest } = section;
        await tx.section.create({ data: { ...srest, content: jsonInput(srest.content), pageId: created.id, createdBy: user.id } });
      }
      return created;
    });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'DUPLICATE_PAGE', entityType: 'Page', entityId: copy.id, after: { from: pageId } });
    return copy;
  });
}

/** Reorders pages by assigning each id its index as the new order. */
export async function reorderPages(
  websiteId: number,
  pageIds: number[]
): Promise<ActionResult<null>> {
  return run(async () => {
    const parsed = ReorderPagesSchema.parse({ websiteId, pageIds });
    const { user, website } = await requireWebsiteAccess(parsed.websiteId, 'pages', 'EDIT');
    await db.$transaction(async (tx) => {
      for (const [index, pageId] of parsed.pageIds.entries()) {
        const exists = await tx.page.findFirst({ where: { id: pageId, websiteId: parsed.websiteId }, select: { id: true } });
        if (!exists) throw new ActionError('One of the pages does not belong to this website.');
        await tx.page.update({ where: { id: pageId }, data: { order: index } });
      }
    });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'REORDER_PAGES', entityType: 'Website', entityId: parsed.websiteId, after: { pageIds: parsed.pageIds } });
    return null;
  });
}

/** Returns all pages for a website. */
export async function listPages(websiteId: number): Promise<ActionResult<Page[]>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ websiteId }).websiteId;
    await requireWebsiteAccess(wsId, 'pages', 'VIEW');
    return db.page.findMany({ where: { websiteId: wsId }, orderBy: { order: 'asc' } });
  });
}

/** Returns a single page by id (with website access checked). */
export async function getPage(id: number): Promise<ActionResult<Page>> {
  return run(async () => {
    const page = await loadPage(id);
    await requireWebsiteAccess(page.websiteId, 'pages', 'VIEW');
    return page;
  });
}

// ── Editor locks (F4.6): one holder per page, 15-minute inactivity expiry ────

const LOCK_TTL_MS = 15 * 60_000;

export interface PageLockInfo {
  pageId: number;
  userId: number;
  userName: string;
  expiresAt: Date;
  lockedByMe: boolean;
}

/** Acquires (or heartbeats) the edit lock for a page. Fails if someone else holds a live lock. */
export async function acquirePageLock(pageId: number): Promise<ActionResult<PageLockInfo>> {
  return run(async () => {
    const id = PageIdSchema.parse({ id: pageId }).id;
    const page = await loadPage(id);
    const { user } = await requireWebsiteAccess(page.websiteId, 'pages', 'EDIT');
    const existing = await db.pageLock.findUnique({ where: { pageId: id } });
    if (existing && existing.userId !== user.id && existing.expiresAt > new Date()) {
      const holder = await db.user.findUnique({ where: { id: existing.userId }, select: { name: true } });
      throw new ActionError(`${holder?.name ?? 'Another user'} is editing this page. It is read-only until their lock expires.`);
    }
    const expiresAt = new Date(Date.now() + LOCK_TTL_MS);
    if (existing) {
      await db.pageLock.update({ where: { pageId: id }, data: { userId: user.id, tenantId: page.tenantId, expiresAt } });
    } else {
      await db.pageLock.create({ data: { pageId: id, userId: user.id, tenantId: page.tenantId, expiresAt } });
    }
    return { pageId: id, userId: user.id, userName: user.name, expiresAt, lockedByMe: true };
  });
}

/** Heartbeat: extends the holder's lock by 15 minutes of inactivity window. */
export async function heartbeatPageLock(pageId: number): Promise<ActionResult<PageLockInfo>> {
  return acquirePageLock(pageId);
}

/** Releases the caller's lock on a page (leaving the editor). */
export async function releasePageLock(pageId: number): Promise<ActionResult<null>> {
  return run(async () => {
    const id = PageIdSchema.parse({ id: pageId }).id;
    const page = await loadPage(id);
    const { user } = await requireWebsiteAccess(page.websiteId, 'pages', 'VIEW');
    await db.pageLock.deleteMany({ where: { pageId: id, userId: user.id } });
    return null;
  });
}

/** Who holds the lock (if anyone live) — used to show the read-only banner. */
export async function getPageLock(pageId: number): Promise<ActionResult<PageLockInfo | null>> {
  return run(async () => {
    const id = PageIdSchema.parse({ id: pageId }).id;
    const page = await loadPage(id);
    const { user } = await requireWebsiteAccess(page.websiteId, 'pages', 'VIEW');
    const lock = await db.pageLock.findUnique({ where: { pageId: id } });
    if (!lock) return null;
    if (lock.expiresAt <= new Date()) {
      await db.pageLock.delete({ where: { id: lock.id } }).catch(() => undefined);
      return null;
    }
    const holder = await db.user.findUnique({ where: { id: lock.userId }, select: { name: true } });
    return {
      pageId: id,
      userId: lock.userId,
      userName: holder?.name ?? 'Another user',
      expiresAt: lock.expiresAt,
      lockedByMe: lock.userId === user.id,
    };
  });
}
