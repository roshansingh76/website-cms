'use server';

import { db } from '@/lib/prisma';
import { Prisma } from '@/generated/prisma';
import { z } from 'zod';
import { logAudit } from '@/lib/audit';
import { run, requireWebsiteAccess, requireUser, ActionError } from '@/lib/guards';
import { templateSupportedKeys } from '@/lib/template-supported-sections';
import type { ActionResult } from '@/types';
import type { Section, SavedSection, SectionType } from '@/generated/prisma';

// ── Schemas ───────────────────────────────────────────────────────────────────

const CreateSectionSchema = z.object({
  sectionTypeKey: z.string().min(1),
  variant: z.string().optional(),
  order: z.number().int().nonnegative().default(0),
  content: z.record(z.unknown()).default({}),
  visible: z.boolean().default(true),
});

const UpdateSectionSchema = z.object({
  variant: z.string().optional(),
  order: z.number().int().nonnegative().optional(),
  content: z.record(z.unknown()).optional(),
  visible: z.boolean().optional(),
});

const SectionIdSchema = z.object({ id: z.coerce.number().int().positive().safe() });

const ReorderSectionsSchema = z.object({
  pageId: z.coerce.number().int().positive().safe(),
  sectionIds: z.array(z.coerce.number().int().positive().safe()),
});

const SaveSectionSchema = z.object({
  id: z.coerce.number().int().positive().safe(),
  name: z.string().trim().min(1).max(120),
});

const ApplySavedSectionSchema = z.object({
  pageId: z.coerce.number().int().positive().safe(),
  savedSectionId: z.coerce.number().int().positive().safe(),
});

// ── Helpers ───────────────────────────────────────────────────────────────────

type JsonRecord = Record<string, unknown>;

async function loadSection(id: number) {
  const section = await db.section.findUnique({ where: { id: SectionIdSchema.parse({ id }).id } });
  if (!section) throw new ActionError('Section not found.');
  return section;
}

async function loadSectionType(key: string) {
  const type = await db.sectionType.findUnique({ where: { key } });
  if (!type) throw new ActionError(`Unknown section type “${key}”.`);
  return type;
}

/**
 * Lightweight validation of section content against its SectionType JSON Schema:
 * required top-level fields must be present, and values must match the declared
 * primitive types (string/integer/boolean/array/object). Deep enum/format checks
 * stay in the editor form generator; this stops structural corruption.
 */
function validateSectionContent(schema: unknown, content: JsonRecord, sectionTypeKey: string) {
  const s = (schema ?? {}) as { required?: string[]; properties?: Record<string, { type?: string }> };
  for (const field of s.required ?? []) {
    const value = content[field];
    if (value === undefined || value === null || value === '') {
      throw new ActionError(`“${field}” is required for a ${sectionTypeKey} section.`);
    }
  }
  for (const [field, prop] of Object.entries(s.properties ?? {})) {
    const value = content[field];
    if (value === undefined || value === null) continue;
    const expected = prop.type;
    if (!expected) continue;
    const ok =
      expected === 'string' ? typeof value === 'string' || (typeof value === 'object' && !Array.isArray(value)) :
      expected === 'integer' || expected === 'number' ? typeof value === 'number' :
      expected === 'boolean' ? typeof value === 'boolean' :
      expected === 'array' ? Array.isArray(value) :
      expected === 'object' ? typeof value === 'object' && !Array.isArray(value) :
      true;
    if (!ok) throw new ActionError(`Field “${field}” must be a ${expected}.`);
  }
}

async function isUnsupported(websiteId: number, sectionTypeKey: string): Promise<boolean> {
  const website = await db.website.findUnique({ where: { id: websiteId }, select: { templateId: true } });
  if (!website?.templateId) return false;
  const template = await db.template.findUnique({ where: { id: website.templateId }, select: { supportedSections: true } });
  const supported = templateSupportedKeys(template?.supportedSections);
  if (supported === null) return false;
  return !supported.includes(sectionTypeKey);
}

// ── Actions ───────────────────────────────────────────────────────────────────

/** Lists a page's sections in order (the editor's data source). */
export async function listSections(pageId: number): Promise<ActionResult<Section[]>> {
  return run(async () => {
    const id = z.coerce.number().int().positive().safe().parse(pageId);
    const page = await db.page.findUnique({ where: { id }, select: { websiteId: true } });
    if (!page) throw new ActionError('Page not found.');
    await requireWebsiteAccess(page.websiteId, 'pages', 'VIEW');
    return db.section.findMany({ where: { pageId: id }, orderBy: { order: 'asc' } });
  });
}

/** Section types + schemas for the editor's library and form generator. */
export async function listSectionTypes(): Promise<ActionResult<SectionType[]>> {
  return run(async () => {
    await requireUser();
    return db.sectionType.findMany({ orderBy: { name: 'asc' } });
  });
}

/** Adds a new section to a page (validated against the type's schema). */
export async function createSection(
  pageId: number,
  input: z.infer<typeof CreateSectionSchema>
): Promise<ActionResult<Section>> {
  return run(async () => {
    const pageIdParsed = z.coerce.number().int().positive().safe().parse(pageId);
    const data = CreateSectionSchema.parse(input);
    const page = await db.page.findUnique({ where: { id: pageIdParsed }, select: { id: true, websiteId: true, tenantId: true } });
    if (!page) throw new ActionError('Page not found.');
    const { user } = await requireWebsiteAccess(page.websiteId, 'pages', 'EDIT');
    const type = await loadSectionType(data.sectionTypeKey);
    validateSectionContent(type.contentSchema, data.content, data.sectionTypeKey);
    const variants = (type.variants as string[] | null) ?? [];
    const variant = data.variant && (variants.length === 0 || variants.includes(data.variant)) ? data.variant : (variants[0] ?? 'default');
    const unsupported = await isUnsupported(page.websiteId, data.sectionTypeKey);

    const section = await db.section.create({
      data: {
        pageId,
        websiteId: page.websiteId,
        tenantId: page.tenantId,
        sectionTypeKey: data.sectionTypeKey,
        variant,
        order: data.order,
        visible: data.visible,
        unsupported,
        content: data.content as Prisma.InputJsonValue,
        createdBy: user.id,
      },
    });
    await logAudit({ tenantId: page.tenantId, userId: user.id, action: 'CREATE_SECTION', entityType: 'Section', entityId: section.id, after: { sectionTypeKey: data.sectionTypeKey, variant } });
    return section;
  });
}

/**
 * Updates a section's content, variant, or order. When the section is linked to a
 * SavedSection, the saved content is updated too — snapshots already resolve linked
 * sections from the SavedSection, so every use updates together (F3.4).
 */
export async function updateSection(
  id: number,
  input: z.infer<typeof UpdateSectionSchema>
): Promise<ActionResult<Section>> {
  return run(async () => {
    const sectionId = SectionIdSchema.parse({ id }).id;
    const data = UpdateSectionSchema.parse(input);
    const existing = await loadSection(sectionId);
    const { user, website } = await requireWebsiteAccess(existing.websiteId, 'pages', 'EDIT');

    if (data.content) {
      const type = await loadSectionType(existing.sectionTypeKey);
      validateSectionContent(type.contentSchema, data.content, existing.sectionTypeKey);
    }

    const updated = await db.$transaction(async (tx) => {
      const next = await tx.section.update({
        where: { id: sectionId },
        data: {
          ...(data.variant ? { variant: data.variant } : {}),
          ...(data.order !== undefined ? { order: data.order } : {}),
          ...(data.content ? { content: data.content as Prisma.InputJsonValue } : {}),
          ...(data.visible !== undefined ? { visible: data.visible } : {}),
        },
      });
      if (existing.savedSectionId && (data.content || data.variant)) {
        await tx.savedSection.update({
          where: { id: existing.savedSectionId },
          data: {
            ...(data.content ? { content: data.content as Prisma.InputJsonValue } : {}),
            ...(data.variant ? { variant: data.variant } : {}),
          },
        });
      }
      return next;
    });

    await logAudit({
      tenantId: website.tenantId, userId: user.id, action: 'UPDATE_SECTION', entityType: 'Section', entityId: sectionId,
      before: { variant: existing.variant, order: existing.order, visible: existing.visible },
      after: { variant: updated.variant, order: updated.order, visible: updated.visible },
    });
    return updated;
  });
}

/** Removes a section from a page. */
export async function deleteSection(id: number): Promise<ActionResult<null>> {
  return run(async () => {
    const sectionId = SectionIdSchema.parse({ id }).id;
    const existing = await loadSection(sectionId);
    const { user, website } = await requireWebsiteAccess(existing.websiteId, 'pages', 'EDIT');
    await db.section.delete({ where: { id: sectionId } });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'DELETE_SECTION', entityType: 'Section', entityId: sectionId, before: { sectionTypeKey: existing.sectionTypeKey } });
    return null;
  });
}

/** Duplicates a section on the same page (directly after the original). */
export async function duplicateSection(id: number): Promise<ActionResult<Section>> {
  return run(async () => {
    const sectionId = SectionIdSchema.parse({ id }).id;
    const existing = await loadSection(sectionId);
    const { user, website } = await requireWebsiteAccess(existing.websiteId, 'pages', 'EDIT');
    const copy = await db.$transaction(async (tx) => {
      const siblings = await tx.section.findMany({ where: { pageId: existing.pageId }, orderBy: { order: 'asc' } });
      const created = await tx.section.create({
        data: {
          pageId: existing.pageId,
          websiteId: existing.websiteId,
          tenantId: existing.tenantId,
          sectionTypeKey: existing.sectionTypeKey,
          variant: existing.variant,
          order: existing.order,
          visible: existing.visible,
          unsupported: existing.unsupported,
          savedSectionId: existing.savedSectionId,
          content: existing.content as Prisma.InputJsonValue,
          createdBy: user.id,
        },
      });
      // place the copy right after the original, then renumber the page
      const ids = siblings.map((s) => s.id);
      ids.splice(ids.indexOf(sectionId) + 1, 0, created.id);
      for (const [index, sid] of ids.entries()) {
        await tx.section.update({ where: { id: sid }, data: { order: index } });
      }
      return created;
    });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'DUPLICATE_SECTION', entityType: 'Section', entityId: copy.id, after: { from: sectionId } });
    return copy;
  });
}

/** Reorders sections on a page by assigning each id its index as the new order. */
export async function reorderSections(
  pageId: number,
  sectionIds: number[]
): Promise<ActionResult<null>> {
  return run(async () => {
    const parsed = ReorderSectionsSchema.parse({ pageId, sectionIds });
    const page = await db.page.findUnique({ where: { id: parsed.pageId }, select: { websiteId: true, tenantId: true } });
    if (!page) throw new ActionError('Page not found.');
    const { user, website } = await requireWebsiteAccess(page.websiteId, 'pages', 'EDIT');
    await db.$transaction(async (tx) => {
      for (const [index, sectionId] of parsed.sectionIds.entries()) {
        const exists = await tx.section.findFirst({ where: { id: sectionId, pageId: parsed.pageId }, select: { id: true } });
        if (!exists) throw new ActionError('One of the sections does not belong to this page.');
        await tx.section.update({ where: { id: sectionId }, data: { order: index } });
      }
    });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'REORDER_SECTIONS', entityType: 'Page', entityId: parsed.pageId, after: { sectionIds: parsed.sectionIds } });
    return null;
  });
}

/** Toggles the visible flag on a section. */
export async function toggleSectionVisibility(id: number): Promise<ActionResult<null>> {
  return run(async () => {
    const sectionId = SectionIdSchema.parse({ id }).id;
    const existing = await loadSection(sectionId);
    const { user, website } = await requireWebsiteAccess(existing.websiteId, 'pages', 'EDIT');
    await db.section.update({ where: { id: sectionId }, data: { visible: !existing.visible } });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'TOGGLE_SECTION_VISIBILITY', entityType: 'Section', entityId: sectionId, before: { visible: existing.visible }, after: { visible: !existing.visible } });
    return null;
  });
}

/** Saves a section as a reusable SavedSection on the website and links this section to it (F3.4). */
export async function saveSection(
  id: number,
  name: string
): Promise<ActionResult<SavedSection>> {
  return run(async () => {
    const parsed = SaveSectionSchema.parse({ id, name });
    const existing = await loadSection(parsed.id);
    const { user, website } = await requireWebsiteAccess(existing.websiteId, 'pages', 'EDIT');
    const saved = await db.$transaction(async (tx) => {
      const created = await tx.savedSection.create({
        data: {
          websiteId: existing.websiteId,
          tenantId: existing.tenantId,
          name: parsed.name,
          sectionTypeKey: existing.sectionTypeKey,
          variant: existing.variant,
          content: existing.content as Prisma.InputJsonValue,
          createdBy: user.id,
        },
      });
      await tx.section.update({ where: { id: parsed.id }, data: { savedSectionId: created.id } });
      return created;
    });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'SAVE_SECTION', entityType: 'SavedSection', entityId: saved.id, after: { name: parsed.name, sectionTypeKey: existing.sectionTypeKey } });
    return saved;
  });
}

/** Lists saved (reusable) sections for a website — the editor library. */
export async function listSavedSections(websiteId: number): Promise<ActionResult<SavedSection[]>> {
  return run(async () => {
    const id = z.coerce.number().int().positive().safe().parse(websiteId);
    await requireWebsiteAccess(id, 'pages', 'VIEW');
    return db.savedSection.findMany({ where: { websiteId: id }, orderBy: { name: 'asc' } });
  });
}

/** Inserts a linked copy of a SavedSection as a new Section on the given page (F3.4). */
export async function applySavedSection(
  pageId: number,
  savedSectionId: number
): Promise<ActionResult<Section>> {
  return run(async () => {
    const parsed = ApplySavedSectionSchema.parse({ pageId, savedSectionId });
    const page = await db.page.findUnique({ where: { id: parsed.pageId }, select: { id: true, websiteId: true, tenantId: true } });
    if (!page) throw new ActionError('Page not found.');
    const { user } = await requireWebsiteAccess(page.websiteId, 'pages', 'EDIT');
    const saved = await db.savedSection.findFirst({ where: { id: parsed.savedSectionId, websiteId: page.websiteId } });
    if (!saved) throw new ActionError('Saved section not found on this website.');
    const count = await db.section.count({ where: { pageId: parsed.pageId } });
    const section = await db.section.create({
      data: {
        pageId: parsed.pageId,
        websiteId: page.websiteId,
        tenantId: page.tenantId,
        sectionTypeKey: saved.sectionTypeKey,
        variant: saved.variant,
        order: count,
        visible: true,
        unsupported: await isUnsupported(page.websiteId, saved.sectionTypeKey),
        savedSectionId: saved.id,
        content: saved.content as Prisma.InputJsonValue,
        createdBy: user.id,
      },
    });
    await logAudit({ tenantId: page.tenantId, userId: user.id, action: 'APPLY_SAVED_SECTION', entityType: 'Section', entityId: section.id, after: { savedSectionId: saved.id } });
    return section;
  });
}

/** Detaches a section from its SavedSection: it keeps a snapshot copy, edits stop propagating (F3.4). */
export async function detachSection(id: number): Promise<ActionResult<Section>> {
  return run(async () => {
    const sectionId = SectionIdSchema.parse({ id }).id;
    const existing = await loadSection(sectionId);
    const { user, website } = await requireWebsiteAccess(existing.websiteId, 'pages', 'EDIT');
    if (!existing.savedSectionId) throw new ActionError('This section is not linked to a saved section.');
    const saved = await db.savedSection.findUnique({ where: { id: existing.savedSectionId } });
    const updated = await db.section.update({
      where: { id: sectionId },
      data: {
        savedSectionId: null,
        content: ((saved?.content ?? existing.content) as Prisma.InputJsonValue),
        variant: saved?.variant ?? existing.variant,
      },
    });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'DETACH_SECTION', entityType: 'Section', entityId: sectionId, before: { savedSectionId: existing.savedSectionId } });
    return updated;
  });
}


/** v6.1: every section on a website with its page — used by the Navigation
 *  page's "Section on a page" picker and by the editor preview to make
 *  SECTION menu links switch page + scroll in the draft preview. */
export async function listSectionIndex(
  websiteId: number,
): Promise<ActionResult<Array<{ id: number; pageId: number; sectionTypeKey: string }>>> {
  return run(async () => {
    const wsId = z.coerce.number().int().positive().safe().parse(websiteId);
    await requireWebsiteAccess(wsId, null, 'VIEW');
    return db.section.findMany({
      where: { websiteId: wsId },
      orderBy: [{ pageId: 'asc' }, { order: 'asc' }],
      select: { id: true, pageId: true, sectionTypeKey: true },
    });
  });
}
