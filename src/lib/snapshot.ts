import { db } from '@/lib/prisma';
import { Prisma } from '@/generated/prisma';
import { websiteLanguages } from '@/lib/i18n';
import { dispatchWebhook } from '@/lib/webhooks';

/**
 * A publish snapshot is the complete, self-contained live state of a website (F14.1).
 * The headless API serves only snapshots, so drafts never leak to visitors.
 */
export interface SnapshotSection {
  id: number;
  type: string;
  variant: string;
  content: unknown;
}
export interface SnapshotPage {
  id: number;
  title: unknown;
  slug: Record<string, string>;
  parentPageId: number | null;
  isHome: boolean;
  isNotFound: boolean;
  showInMenu: boolean;
  order: number;
  seo: { title: unknown; description: unknown; image: string | null; noIndex: boolean };
  sections: SnapshotSection[];
  updatedAt: string;
}
export interface SnapshotPost {
  id: number;
  title: unknown;
  slug: Record<string, string>;
  excerpt: unknown;
  body: unknown;
  featuredImageId: number | null;
  author: { id: number; name: string };
  categoryIds: number[];
  tagIds: number[];
  publishedAt: string | null;
  seo: { title: unknown; description: unknown; image: string | null };
  updatedAt: string;
}
export interface SnapshotMenuItem {
  id: number;
  label: unknown;
  linkType: string;
  targetId: number | null;
  url: string | null;
  openInNewTab: boolean;
  parentItemId: number | null;
  order: number;
}
export interface Snapshot {
  schemaVersion: 1;
  website: {
    id: number;
    name: string;
    siteUrl: string | null;
    defaultLanguage: string;
    languages: string[];
    timezone: string;
    logoLightId: number | null;
    logoDarkId: number | null;
    faviconId: number | null;
    template: { id: number; name: string } | null;
  };
  theme: {
    primaryColor: string; secondaryColor: string; accentColor: string;
    headingFont: string; bodyFont: string; buttonStyle: string; customCss: string | null;
    // v5.0 layout possibilities. Optional so snapshots published before v5.0
    // (schemaVersion 1) still type-check — renderers default to boxed/logo-left.
    layoutWidth?: string; headerLayout?: string; headerSticky?: boolean; footerLayout?: string;
  } | null;
  seo: {
    siteTitle: unknown; defaultDescription: unknown; defaultShareImageId: number | null;
    analyticsId: string | null; searchConsoleCode: string | null; robotsRules: string | null;
  } | null;
  pages: SnapshotPage[];
  posts: SnapshotPost[];
  categories: { id: number; name: unknown; slug: Record<string, string> }[];
  tags: { id: number; name: unknown; slug: Record<string, string> }[];
  menus: { header: SnapshotMenuItem[]; footer: SnapshotMenuItem[] };
  locations: {
    id: number; name: unknown; address: unknown; phones: unknown; emails: unknown;
    openingHours: unknown; latitude: number | null; longitude: number | null; isPrimary: boolean; order: number;
  }[];
  forms: { id: number; name: string; fields: unknown; successMessage: unknown; captchaEnabled: boolean; redirectPageId: number | null }[];
  redirects: { fromPath: string; toPath: string; type: 301 | 302 }[];
  media: Record<string, { url: string; type: string; width: number | null; height: number | null; alt: unknown; variants: unknown }>;
}

const asSlug = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, string>) : {});

/** Builds a snapshot of the current draft state. */
export async function buildSnapshot(websiteId: number): Promise<Snapshot> {
  // v6.0 query trim: select ONLY the columns the snapshot actually maps
  // (was: full Website/Template/Theme/SeoSettings rows).
  const website = await db.website.findUniqueOrThrow({
    where: { id: websiteId },
    select: {
      id: true, name: true, siteUrl: true, defaultLanguage: true, languages: true, timezone: true,
      logoLightId: true, logoDarkId: true, faviconId: true,
      template: { select: { id: true, name: true } },
      theme: { select: { primaryColor: true, secondaryColor: true, accentColor: true, headingFont: true, bodyFont: true, buttonStyle: true, customCss: true, layoutWidth: true, headerLayout: true, headerSticky: true, footerLayout: true } },
      seoSettings: { select: { siteTitle: true, defaultDescription: true, defaultShareImageId: true, analyticsId: true, searchConsoleCode: true, robotsRules: true } },
    },
  });
  const now = new Date();
  const [pages, posts, categories, tags, menus, locations, forms, redirects, media] = await Promise.all([
    db.page.findMany({
      where: { websiteId },
      orderBy: { order: 'asc' },
      // v6.0: explicit column select (savedSection was fetched whole).
      select: {
        id: true, title: true, slug: true, parentPageId: true, isHome: true, isNotFound: true,
        showInMenu: true, order: true, seoTitle: true, seoDescription: true, seoImage: true,
        noIndex: true, updatedAt: true,
        sections: {
          where: { visible: true, unsupported: false },
          orderBy: { order: 'asc' },
          select: { id: true, sectionTypeKey: true, variant: true, content: true, savedSection: { select: { variant: true, content: true } } },
        },
      },
    }),
    db.post.findMany({
      where: {
        websiteId,
        OR: [{ status: 'PUBLISHED' }, { status: 'SCHEDULED', publishedAt: { lte: now } }],
      },
      orderBy: { publishedAt: 'desc' },
      // v6.0: join rows trimmed to the FK columns the snapshot maps.
      select: {
        id: true, title: true, slug: true, excerpt: true, body: true, featuredImageId: true,
        publishedAt: true, seoTitle: true, seoDescription: true, seoImage: true, updatedAt: true,
        author: { select: { id: true, name: true } },
        categories: { select: { categoryId: true } },
        tags: { select: { tagId: true } },
      },
    }),
    // v6.0: every list below selects only the columns the snapshot maps.
    db.category.findMany({ where: { websiteId }, select: { id: true, name: true, slug: true } }),
    db.tag.findMany({ where: { websiteId }, select: { id: true, name: true, slug: true } }),
    db.menu.findMany({ where: { websiteId }, select: { location: true, items: { orderBy: { order: 'asc' }, select: { id: true, label: true, linkType: true, targetId: true, url: true, openInNewTab: true, parentItemId: true, order: true } } } }),
    db.location.findMany({ where: { websiteId }, orderBy: { order: 'asc' }, select: { id: true, name: true, address: true, phones: true, emails: true, openingHours: true, latitude: true, longitude: true, isPrimary: true, order: true } }),
    db.form.findMany({ where: { websiteId }, select: { id: true, name: true, fields: true, successMessage: true, captchaEnabled: true, redirectPageId: true } }),
    db.redirect.findMany({ where: { websiteId }, select: { fromPath: true, toPath: true, type: true } }),
    db.mediaAsset.findMany({ where: { websiteId }, select: { id: true, fileUrl: true, fileType: true, width: true, height: true, altText: true, variants: true } }),
  ]);

  const menuItems = (loc: 'HEADER' | 'FOOTER'): SnapshotMenuItem[] =>
    (menus.find((m) => m.location === loc)?.items ?? []).map((i) => ({
      id: i.id, label: i.label, linkType: i.linkType, targetId: i.targetId, url: i.url,
      openInNewTab: i.openInNewTab, parentItemId: i.parentItemId, order: i.order,
    }));

  return {
    schemaVersion: 1,
    website: {
      id: website.id,
      name: website.name,
      siteUrl: website.siteUrl,
      defaultLanguage: website.defaultLanguage,
      languages: websiteLanguages(website.languages, website.defaultLanguage),
      timezone: website.timezone,
      logoLightId: website.logoLightId,
      logoDarkId: website.logoDarkId,
      faviconId: website.faviconId,
      template: website.template ? { id: website.template.id, name: website.template.name } : null,
    },
    theme: website.theme && {
      primaryColor: website.theme.primaryColor, secondaryColor: website.theme.secondaryColor,
      accentColor: website.theme.accentColor, headingFont: website.theme.headingFont,
      bodyFont: website.theme.bodyFont, buttonStyle: website.theme.buttonStyle, customCss: website.theme.customCss,
      layoutWidth: website.theme.layoutWidth, headerLayout: website.theme.headerLayout,
      headerSticky: website.theme.headerSticky, footerLayout: website.theme.footerLayout,
    },
    seo: website.seoSettings && {
      siteTitle: website.seoSettings.siteTitle, defaultDescription: website.seoSettings.defaultDescription,
      defaultShareImageId: website.seoSettings.defaultShareImageId, analyticsId: website.seoSettings.analyticsId,
      searchConsoleCode: website.seoSettings.searchConsoleCode, robotsRules: website.seoSettings.robotsRules,
    },
    pages: pages.map((p) => ({
      id: p.id, title: p.title, slug: asSlug(p.slug), parentPageId: p.parentPageId, isHome: p.isHome,
      isNotFound: p.isNotFound, showInMenu: p.showInMenu, order: p.order,
      seo: { title: p.seoTitle, description: p.seoDescription, image: p.seoImage, noIndex: p.noIndex },
      // Saved (reusable) sections: content comes from the SavedSection so edits update every use (F3.4).
      sections: p.sections.map((s) => ({
        id: s.id,
        type: s.sectionTypeKey,
        variant: s.savedSection?.variant ?? s.variant,
        content: s.savedSection?.content ?? s.content,
      })),
      updatedAt: p.updatedAt.toISOString(),
    })),
    posts: posts.map((p) => ({
      id: p.id, title: p.title, slug: asSlug(p.slug), excerpt: p.excerpt, body: p.body,
      featuredImageId: p.featuredImageId, author: p.author,
      categoryIds: p.categories.map((c) => c.categoryId), tagIds: p.tags.map((t) => t.tagId),
      publishedAt: (p.publishedAt ?? p.updatedAt).toISOString(),
      seo: { title: p.seoTitle, description: p.seoDescription, image: p.seoImage },
      updatedAt: p.updatedAt.toISOString(),
    })),
    categories: categories.map((c) => ({ id: c.id, name: c.name, slug: asSlug(c.slug) })),
    tags: tags.map((t) => ({ id: t.id, name: t.name, slug: asSlug(t.slug) })),
    menus: { header: menuItems('HEADER'), footer: menuItems('FOOTER') },
    locations: locations.map((l) => ({
      id: l.id, name: l.name, address: l.address, phones: l.phones, emails: l.emails,
      openingHours: l.openingHours, latitude: l.latitude, longitude: l.longitude, isPrimary: l.isPrimary, order: l.order,
    })),
    forms: forms.map((f) => ({
      id: f.id, name: f.name, fields: f.fields, successMessage: f.successMessage,
      captchaEnabled: f.captchaEnabled, redirectPageId: f.redirectPageId,
    })),
    redirects: redirects.map((r) => ({ fromPath: r.fromPath, toPath: r.toPath, type: r.type === 'PERMANENT' ? 301 : 302 })),
    media: Object.fromEntries(
      media.map((m) => [m.id, { url: m.fileUrl, type: m.fileType, width: m.width, height: m.height, alt: m.altText, variants: m.variants }]),
    ),
  };
}

// v6.0: the headless API used to re-read the full snapshot JSON (often
// megabytes) from PublishVersion on EVERY request. Now: one cheap indexed
// row (versionNumber + publishedAt) validates a short-lived in-memory cache;
// the big JSON is fetched only when the version changes (i.e. on publish).
const liveCache = new Map<number, { versionNumber: number; publishedAt: Date; snapshot: Snapshot; expiresAt: number }>();

export async function getLiveSnapshot(websiteId: number): Promise<{ snapshot: Snapshot; versionNumber: number; publishedAt: Date } | null> {
  const head = await db.publishVersion.findFirst({
    where: { websiteId }, orderBy: { versionNumber: 'desc' },
    select: { versionNumber: true, publishedAt: true },
  });
  if (!head) return null;
  const hit = liveCache.get(websiteId);
  if (hit && hit.versionNumber === head.versionNumber && Date.now() < hit.expiresAt) {
    return { snapshot: hit.snapshot, versionNumber: hit.versionNumber, publishedAt: hit.publishedAt };
  }
  const v = await db.publishVersion.findFirst({
    where: { websiteId, versionNumber: head.versionNumber },
    select: { snapshot: true },
  });
  if (!v) return null;
  const entry = { versionNumber: head.versionNumber, publishedAt: head.publishedAt, snapshot: v.snapshot as unknown as Snapshot, expiresAt: Date.now() + 30_000 };
  if (liveCache.size > 200) liveCache.clear();
  liveCache.set(websiteId, entry);
  return { snapshot: entry.snapshot, versionNumber: entry.versionNumber, publishedAt: entry.publishedAt };
}

/** Drops the cached live snapshot (e.g. after rollback on another instance). */
export function invalidateLiveSnapshot(websiteId: number): void {
  liveCache.delete(websiteId);
}

async function saveVersion(websiteId: number, tenantId: number, userId: number | string, snapshot: Snapshot, note?: string) {
  const publishedBy = typeof userId === 'string' ? parseInt(userId, 10) : userId;
  // Serializable retry loop guards against two publishes picking the same version number.
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.$transaction(async (tx) => {
        const last = await tx.publishVersion.findFirst({ where: { websiteId }, orderBy: { versionNumber: 'desc' } });
        return tx.publishVersion.create({
          data: {
            websiteId, tenantId, publishedBy, note,
            versionNumber: (last?.versionNumber ?? 0) + 1,
            snapshot: snapshot as unknown as Prisma.InputJsonValue,
          },
        });
      }, { isolationLevel: 'Serializable' });
    } catch (e) {
      if (attempt >= 3) throw e;
    }
  }
}

async function afterPublish(websiteId: number, versionNumber: number, scope: string) {
  const website = await db.website.findUniqueOrThrow({ where: { id: websiteId }, select: { id: true, tenantId: true, status: true, webhookUrl: true, webhookSecret: true } });
  if (website.status === 'DRAFT') {
    await db.website.update({ where: { id: websiteId }, data: { status: 'LIVE' } });
  }
  await dispatchWebhook(website, 'publish', { versionNumber, scope });
}

/** Publishes the whole website (F14.2): snapshot the draft, mark pages published, notify. */
export async function publishWholeSite(websiteId: number, userId: number | string, note?: string) {
  const website = await db.website.findUniqueOrThrow({ where: { id: websiteId }, select: { tenantId: true } });
  const snapshot = await buildSnapshot(websiteId);
  const version = await saveVersion(websiteId, website.tenantId, userId, snapshot, note);
  await db.page.updateMany({ where: { websiteId }, data: { status: 'PUBLISHED' } });
  await afterPublish(websiteId, version.versionNumber, 'website');
  return version;
}

/**
 * Publishes a single page or post (F14.2) by patching it into the current live snapshot.
 * Falls back to a whole-site publish when the site has never been published.
 */
export async function publishSingle(websiteId: number, userId: number | string, kind: 'page' | 'post', id: number, note?: string) {
  const live = await getLiveSnapshot(websiteId);
  if (!live) return publishWholeSite(websiteId, userId, note ?? `First publish (via ${kind})`);
  const website = await db.website.findUniqueOrThrow({ where: { id: websiteId }, select: { id: true, tenantId: true } });
  // v6.0: flip the post to PUBLISHED *before* the single snapshot build
  // (this path used to buildSnapshot twice — two full 10-query passes).
  if (kind === 'post') {
    const cur = await db.post.findUniqueOrThrow({ where: { id }, select: { publishedAt: true } });
    await db.post.update({ where: { id }, data: { status: 'PUBLISHED', publishedAt: cur.publishedAt ?? new Date() } });
  }
  const draft = await buildSnapshot(websiteId);
  const next: Snapshot = { ...live.snapshot, media: { ...live.snapshot.media, ...draft.media } };

  if (kind === 'page') {
    const page = draft.pages.find((p) => p.id === id);
    if (!page) throw new Error('Page not found');
    next.pages = [...live.snapshot.pages.filter((p) => p.id !== id), page].sort((a, b) => a.order - b.order);
    if (page.isHome) next.pages = next.pages.map((p) => (p.id === id ? p : { ...p, isHome: false }));
    await db.page.update({ where: { id }, data: { status: 'PUBLISHED' } });
  } else {
    const post = draft.posts.find((p) => p.id === id);
    if (!post) throw new Error('Post not found');
    next.posts = [post, ...live.snapshot.posts.filter((p) => p.id !== id)].sort(
      (a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''),
    );
    next.categories = draft.categories;
    next.tags = draft.tags;
  }
  next.redirects = draft.redirects;
  const version = await saveVersion(websiteId, website.tenantId, userId, next, note ?? `Published ${kind}`);
  await afterPublish(websiteId, version.versionNumber, kind);
  return version;
}

/** Makes an older version live again by re-publishing its snapshot as a new version (F14.4). */
export async function rollbackTo(websiteId: number, userId: number | string, versionId: number) {
  const old = await db.publishVersion.findFirst({ where: { id: versionId, websiteId } });
  if (!old) throw new Error('Version not found');
  const version = await saveVersion(
    websiteId, old.tenantId, userId, old.snapshot as unknown as Snapshot, `Rollback to version ${old.versionNumber}`,
  );
  await afterPublish(websiteId, version.versionNumber, 'rollback');
  return version;
}
