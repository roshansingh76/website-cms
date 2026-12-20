'use server';

import { z } from 'zod';
import { db } from '@/lib/prisma';
import { Prisma } from '@/generated/prisma';
import type { MediaFolder } from '@/generated/prisma';
import { logAudit } from '@/lib/audit';
import { ActionError, requireWebsiteAccess, run } from '@/lib/guards';
import { websiteLanguages, tr } from '@/lib/i18n';
import { deleteMediaFiles } from '@/lib/storage';
import type { ActionResult, MediaAsset } from '@/types';

// Uploads are handled by the route handler POST /api/media/upload (server actions have a 1 MB body limit).

// ── Schemas ───────────────────────────────────────────────────────────────────

const Id = z.coerce.number().int().positive().safe();

const UpdateMediaAssetSchema = z.object({
  altText: z.record(z.string().min(2).max(10), z.string().max(500)).optional(),
  folderId: Id.nullable().optional(),
});

const FolderNameSchema = z.string().trim().min(1, 'Folder name is required').max(100);

const CreateMediaFolderSchema = z.object({
  name: FolderNameSchema,
  parentFolderId: Id.nullable().optional(),
});

const UpdateMediaFolderSchema = z.object({
  name: FolderNameSchema.optional(),
  parentFolderId: Id.nullable().optional(),
});

const ListSchema = z.object({
  /** undefined / 'all': every folder; null: root only; number: that folder. */
  folderId: z.union([Id, z.null(), z.literal('all')]).optional(),
  search: z.string().trim().max(200).optional(),
});

export interface AssetUsage {
  kind: 'website-logo-light' | 'website-logo-dark' | 'website-favicon' | 'post-featured' | 'post-seo' | 'page-seo' | 'seo-default-share' | 'section' | 'saved-section';
  id: number;
  label: string;
}

export interface MediaLibrary {
  assets: MediaAsset[];
  folders: MediaFolder[];
  languages: string[];
  defaultLanguage: string;
  storage: { usedBytes: number; limitBytes: number; planName: string };
}

// ── Helpers ───────────────────────────────────────────────────────────────────

async function loadAsset(id: number) {
  const asset = await db.mediaAsset.findUnique({ where: { id: Id.parse(id) } });
  if (!asset) throw new ActionError('Media asset not found.');
  return asset;
}

async function assertFolder(websiteId: number, folderId: number | null | undefined) {
  if (!folderId) return;
  const folder = await db.mediaFolder.findFirst({ where: { id: folderId, websiteId }, select: { id: true } });
  if (!folder) throw new ActionError('Folder not found.');
}

async function storageSummary(tenantId: number) {
  const tenant = await db.tenant.findUnique({ where: { id: tenantId }, include: { plan: true } });
  const used = await db.mediaAsset.aggregate({ where: { tenantId }, _sum: { size: true } });
  return {
    usedBytes: used._sum.size ?? 0,
    limitBytes: (tenant?.plan.maxStorageMb ?? 0) * 1024 * 1024,
    planName: tenant?.plan.name ?? '',
  };
}

async function findUsages(websiteId: number, asset: { id: number; fileUrl: string }, defaultLanguage: string): Promise<AssetUsage[]> {
  const { id, fileUrl } = asset;
  const imageRef = { OR: [{ seoImage: String(id) }, { seoImage: fileUrl }, { seoImage: { endsWith: fileUrl } }] };
  const [website, posts, seoPosts, seoPages, seo, sections, saved] = await Promise.all([
    db.website.findUnique({ where: { id: websiteId }, select: { logoLightId: true, logoDarkId: true, faviconId: true } }),
    db.post.findMany({ where: { websiteId, featuredImageId: id }, select: { id: true, title: true } }),
    db.post.findMany({ where: { websiteId, ...imageRef }, select: { id: true, title: true } }),
    db.page.findMany({ where: { websiteId, ...imageRef }, select: { id: true, title: true } }),
    db.seoSettings.findFirst({ where: { websiteId, defaultShareImageId: id }, select: { id: true } }),
    db.$queryRaw<{ id: number; pageId: number; sectionTypeKey: string }[]>`
      SELECT id, "pageId", "sectionTypeKey" FROM "Section"
      WHERE "websiteId" = ${websiteId} AND content::text LIKE '%' || ${id} || '%'`,
    db.$queryRaw<{ id: number; name: string }[]>`
      SELECT id, name FROM "SavedSection"
      WHERE "websiteId" = ${websiteId} AND content::text LIKE '%' || ${id} || '%'`,
  ]);
  const t = (v: unknown) => tr(v, defaultLanguage, defaultLanguage) || '(untitled)';
  const usages: AssetUsage[] = [];
  if (website?.logoLightId === id) usages.push({ kind: 'website-logo-light', id: websiteId, label: 'Website logo (light)' });
  if (website?.logoDarkId === id) usages.push({ kind: 'website-logo-dark', id: websiteId, label: 'Website logo (dark)' });
  if (website?.faviconId === id) usages.push({ kind: 'website-favicon', id: websiteId, label: 'Website favicon' });
  for (const p of posts) usages.push({ kind: 'post-featured', id: p.id, label: `Featured image of post "${t(p.title)}"` });
  for (const p of seoPosts) usages.push({ kind: 'post-seo', id: p.id, label: `Share image of post "${t(p.title)}"` });
  for (const p of seoPages) usages.push({ kind: 'page-seo', id: p.id, label: `Share image of page "${t(p.title)}"` });
  if (seo) usages.push({ kind: 'seo-default-share', id: seo.id, label: 'Default share image (SEO settings)' });
  if (sections.length) {
    const pages = await db.page.findMany({
      where: { websiteId, id: { in: [...new Set(sections.map((s) => s.pageId))] } },
      select: { id: true, title: true },
    });
    const byId = new Map(pages.map((p) => [p.id, p]));
    for (const s of sections) {
      usages.push({ kind: 'section', id: s.id, label: `"${s.sectionTypeKey}" section on page "${t(byId.get(s.pageId)?.title)}"` });
    }
  }
  for (const s of saved) usages.push({ kind: 'saved-section', id: s.id, label: `Saved section "${s.name}"` });
  return usages;
}

// ── Library ───────────────────────────────────────────────────────────────────

/** Everything the media page needs: assets (filtered), all folders, languages and storage usage (F8.2, F8.5). */
export async function getMediaLibrary(
  websiteId: number,
  filters: z.input<typeof ListSchema> = {},
): Promise<ActionResult<MediaLibrary>> {
  return run(async () => {
    const { website } = await requireWebsiteAccess(websiteId, 'media', 'VIEW');
    const f = ListSchema.parse(filters);
    const [assets, folders, storage] = await Promise.all([
      db.mediaAsset.findMany({
        where: {
          websiteId,
          ...(f.folderId === undefined || f.folderId === 'all' ? {} : { folderId: f.folderId }),
          // No original filename column yet: search the stored file URL.
          ...(f.search ? { fileUrl: { contains: f.search, mode: 'insensitive' as const } } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
      db.mediaFolder.findMany({ where: { websiteId }, orderBy: { name: 'asc' } }),
      storageSummary(website.tenantId),
    ]);
    return {
      assets,
      folders,
      languages: websiteLanguages(website.languages, website.defaultLanguage),
      defaultLanguage: website.defaultLanguage,
      storage,
    };
  });
}

/** Lists media assets for a website. `folderId` undefined/null: all folders. Optional filename search. */
export async function listMediaAssets(
  websiteId: number,
  folderId?: number | null,
  search?: string,
): Promise<ActionResult<MediaAsset[]>> {
  return run(async () => {
    await requireWebsiteAccess(websiteId, 'media', 'VIEW');
    const f = ListSchema.parse({ folderId: folderId ?? 'all', search });
    return db.mediaAsset.findMany({
      where: {
        websiteId,
        ...(f.folderId === 'all' ? {} : { folderId: f.folderId }),
        ...(f.search ? { fileUrl: { contains: f.search, mode: 'insensitive' as const } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
  });
}

/** Storage used by the tenant vs the plan limit (F8.5). */
export async function getStorageUsage(websiteId: number): Promise<ActionResult<{ usedBytes: number; limitBytes: number; planName: string }>> {
  return run(async () => {
    const { website } = await requireWebsiteAccess(websiteId, 'media', 'VIEW');
    return storageSummary(website.tenantId);
  });
}

// ── Assets ────────────────────────────────────────────────────────────────────

/** Updates alt text (per language, F8.4) or folder of a media asset. */
export async function updateMediaAsset(
  id: number,
  input: z.input<typeof UpdateMediaAssetSchema>,
): Promise<ActionResult<MediaAsset>> {
  return run(async () => {
    const asset = await loadAsset(id);
    const { user, website } = await requireWebsiteAccess(asset.websiteId, 'media', 'EDIT');
    const data = UpdateMediaAssetSchema.parse(input);
    let altText: Record<string, string> | undefined;
    if (data.altText) {
      const langs = websiteLanguages(website.languages, website.defaultLanguage);
      altText = Object.fromEntries(Object.entries(data.altText).filter(([k, v]) => langs.includes(k) && v.trim() !== '').map(([k, v]) => [k, v.trim()]));
    }
    if (data.folderId !== undefined) await assertFolder(website.id, data.folderId);
    const updated = await db.mediaAsset.update({
      where: { id: asset.id },
      data: {
        ...(altText ? { altText } : {}),
        ...(data.folderId !== undefined ? { folderId: data.folderId } : {}),
      },
    });
    await logAudit({
      tenantId: website.tenantId, userId: user.id, action: 'UPDATE_MEDIA_ASSET', entityType: 'MediaAsset', entityId: asset.id,
      before: { altText: asset.altText, folderId: asset.folderId }, after: { altText: updated.altText, folderId: updated.folderId },
    });
    return updated;
  });
}

/** Moves a media asset to a different folder (or to the root when folderId is null). */
export async function moveAsset(id: number, folderId: number | null): Promise<ActionResult<MediaAsset>> {
  return run(async () => {
    const asset = await loadAsset(id);
    const { user, website } = await requireWebsiteAccess(asset.websiteId, 'media', 'EDIT');
    const target = Id.nullable().parse(folderId);
    await assertFolder(website.id, target);
    const updated = await db.mediaAsset.update({ where: { id: asset.id }, data: { folderId: target } });
    await logAudit({
      tenantId: website.tenantId, userId: user.id, action: 'MOVE_ASSET', entityType: 'MediaAsset', entityId: asset.id,
      before: { folderId: asset.folderId }, after: { folderId: target },
    });
    return updated;
  });
}

/** Lists where an asset is used (F8.5). */
export async function getAssetUsage(assetId: number): Promise<ActionResult<AssetUsage[]>> {
  return run(async () => {
    const asset = await loadAsset(assetId);
    const { website } = await requireWebsiteAccess(asset.websiteId, 'media', 'VIEW');
    return findUsages(website.id, asset, website.defaultLanguage);
  });
}

/**
 * Deletes a media asset and its files. If the asset is in use and `force` is not set, nothing is
 * deleted and the usages are returned so the UI can ask for confirmation.
 */
export async function deleteMediaAsset(
  id: number,
  options: { force?: boolean } = {},
): Promise<ActionResult<{ deleted: boolean; usages: AssetUsage[] }>> {
  return run(async () => {
    const asset = await loadAsset(id);
    const { user, website } = await requireWebsiteAccess(asset.websiteId, 'media', 'EDIT');
    const usages = await findUsages(website.id, asset, website.defaultLanguage);
    if (usages.length > 0 && !options.force) return { deleted: false, usages };

    const imageRef = { OR: [{ seoImage: String(asset.id) }, { seoImage: asset.fileUrl }, { seoImage: { endsWith: asset.fileUrl } }] };
    await db.$transaction([
      db.website.updateMany({ where: { id: website.id, logoLightId: asset.id }, data: { logoLightId: null } }),
      db.website.updateMany({ where: { id: website.id, logoDarkId: asset.id }, data: { logoDarkId: null } }),
      db.website.updateMany({ where: { id: website.id, faviconId: asset.id }, data: { faviconId: null } }),
      db.post.updateMany({ where: { websiteId: website.id, featuredImageId: asset.id }, data: { featuredImageId: null } }),
      db.post.updateMany({ where: { websiteId: website.id, ...imageRef }, data: { seoImage: null } }),
      db.page.updateMany({ where: { websiteId: website.id, ...imageRef }, data: { seoImage: null } }),
      db.seoSettings.updateMany({ where: { websiteId: website.id, defaultShareImageId: asset.id }, data: { defaultShareImageId: null } }),
      db.mediaAsset.delete({ where: { id: asset.id } }),
    ]);
    await deleteMediaFiles(asset.fileUrl, asset.variants);
    await logAudit({
      tenantId: website.tenantId, userId: user.id, action: 'DELETE_MEDIA_ASSET', entityType: 'MediaAsset', entityId: asset.id,
      before: { fileUrl: asset.fileUrl, size: asset.size, usages: usages.map((u) => u.label) } as Prisma.JsonObject,
    });
    return { deleted: true, usages };
  });
}

// ── Folders ───────────────────────────────────────────────────────────────────

/** Creates a media folder (optionally nested) in a website's library. */
export async function createMediaFolder(
  websiteId: number,
  input: z.input<typeof CreateMediaFolderSchema>,
): Promise<ActionResult<MediaFolder>> {
  return run(async () => {
    const { user, website } = await requireWebsiteAccess(websiteId, 'media', 'EDIT');
    const data = CreateMediaFolderSchema.parse(input);
    await assertFolder(website.id, data.parentFolderId);
    const folder = await db.mediaFolder.create({
      data: { websiteId: website.id, tenantId: website.tenantId, name: data.name, parentFolderId: data.parentFolderId ?? null, createdBy: user.id },
    });
    await logAudit({
      tenantId: website.tenantId, userId: user.id, action: 'CREATE_MEDIA_FOLDER', entityType: 'MediaFolder', entityId: folder.id,
      after: { name: folder.name, parentFolderId: folder.parentFolderId },
    });
    return folder;
  });
}

/** Renames a folder or moves it under another folder (cycles are rejected). */
export async function updateMediaFolder(id: number, input: z.input<typeof UpdateMediaFolderSchema>): Promise<ActionResult<MediaFolder>> {
  return run(async () => {
    const folder = await db.mediaFolder.findUnique({ where: { id: Id.parse(id) } });
    if (!folder) throw new ActionError('Folder not found.');
    const { user, website } = await requireWebsiteAccess(folder.websiteId, 'media', 'EDIT');
    const data = UpdateMediaFolderSchema.parse(input);
    if (data.parentFolderId) {
      await assertFolder(website.id, data.parentFolderId);
      const all = await db.mediaFolder.findMany({ where: { websiteId: website.id }, select: { id: true, parentFolderId: true } });
      const parentOf = new Map(all.map((f) => [f.id, f.parentFolderId]));
      for (let cur: number | null | undefined = data.parentFolderId; cur; cur = parentOf.get(cur)) {
        if (cur === folder.id) throw new ActionError('A folder cannot be moved inside itself.');
      }
    }
    const updated = await db.mediaFolder.update({
      where: { id: folder.id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.parentFolderId !== undefined ? { parentFolderId: data.parentFolderId } : {}),
      },
    });
    await logAudit({
      tenantId: website.tenantId, userId: user.id, action: 'UPDATE_MEDIA_FOLDER', entityType: 'MediaFolder', entityId: folder.id,
      before: { name: folder.name, parentFolderId: folder.parentFolderId }, after: { name: updated.name, parentFolderId: updated.parentFolderId },
    });
    return updated;
  });
}

/** Deletes a folder: its assets move to the root and its subfolders move up to its parent. */
export async function deleteMediaFolder(id: number): Promise<ActionResult<null>> {
  return run(async () => {
    const folder = await db.mediaFolder.findUnique({ where: { id: Id.parse(id) } });
    if (!folder) throw new ActionError('Folder not found.');
    const { user, website } = await requireWebsiteAccess(folder.websiteId, 'media', 'EDIT');
    await db.$transaction([
      db.mediaAsset.updateMany({ where: { websiteId: website.id, folderId: folder.id }, data: { folderId: null } }),
      db.mediaFolder.updateMany({ where: { websiteId: website.id, parentFolderId: folder.id }, data: { parentFolderId: folder.parentFolderId } }),
      db.mediaFolder.delete({ where: { id: folder.id } }),
    ]);
    await logAudit({
      tenantId: website.tenantId, userId: user.id, action: 'DELETE_MEDIA_FOLDER', entityType: 'MediaFolder', entityId: folder.id,
      before: { name: folder.name, parentFolderId: folder.parentFolderId },
    });
    return null;
  });
}
