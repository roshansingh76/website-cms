'use server';

import { db } from '@/lib/prisma';
import { Prisma } from '@/generated/prisma';
import { z } from 'zod';
import { logAudit } from '@/lib/audit';
import { run, requireWebsiteAccess, requirePublisher, ActionError } from '@/lib/guards';
import { slugify, uniqueSlug } from '@/lib/slug';
import { tr, websiteLanguages } from '@/lib/i18n';
import { publishSingle } from '@/lib/snapshot';
import type { ActionResult, Post, Category, Tag } from '@/types';

// ── Schemas ───────────────────────────────────────────────────────────────────

const Translatable = z.record(z.string().min(2).max(10), z.string().max(100000));

const CreatePostSchema = z.object({
  title: Translatable,
  slug: Translatable.optional(),
  excerpt: Translatable.optional(),
  body: Translatable.optional(),
  featuredImageId: z.coerce.number().int().positive().safe().nullable().optional(),
  authorUserId: z.coerce.number().int().positive().safe().optional(),
  categoryIds: z.array(z.coerce.number().int().positive().safe()).default([]),
  tagIds: z.array(z.coerce.number().int().positive().safe()).default([]),
  seoTitle: Translatable.optional(),
  seoDescription: Translatable.optional(),
  seoImage: z.string().max(1000).nullable().optional(),
});

const UpdatePostSchema = z.object({
  title: Translatable.optional(),
  slug: Translatable.optional(),
  excerpt: Translatable.optional(),
  body: Translatable.optional(),
  featuredImageId: z.coerce.number().int().positive().safe().nullable().optional(),
  authorUserId: z.coerce.number().int().positive().safe().optional(),
  categoryIds: z.array(z.coerce.number().int().positive().safe()).optional(),
  tagIds: z.array(z.coerce.number().int().positive().safe()).optional(),
  seoTitle: Translatable.optional(),
  seoDescription: Translatable.optional(),
  seoImage: z.string().max(1000).nullable().optional(),
});

const PostIdSchema = z.object({ id: z.coerce.number().int().positive().safe() });
const WebsiteIdSchema = z.object({ websiteId: z.coerce.number().int().positive().safe() });

const SchedulePostSchema = z.object({
  id: z.coerce.number().int().positive().safe(),
  publishAt: z.coerce.date(),
});

const ListPostsFiltersSchema = z.object({
  status: z.enum(['DRAFT', 'SCHEDULED', 'PUBLISHED']).optional(),
  categoryId: z.coerce.number().int().positive().safe().optional(),
  tagId: z.coerce.number().int().positive().safe().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
}).optional().default({});

const CreateCategorySchema = z.object({
  name: Translatable,
  slug: Translatable.optional(),
});

const CreateTagSchema = z.object({
  name: Translatable,
  slug: Translatable.optional(),
});

// ── Helpers ───────────────────────────────────────────────────────────────────

async function loadPost(id: number) {
  const post = await db.post.findUnique({ where: { id: PostIdSchema.parse({ id }).id } });
  if (!post) throw new ActionError('Post not found.');
  return post;
}

async function resolvePostSlug(
  websiteId: number,
  languages: string[],
  defaultLanguage: string,
  input: Record<string, string> | undefined,
  title: Record<string, string>,
  excludePostId?: number,
) {
  const slug: Record<string, string> = {};
  // v6.0: fetch existing slugs ONCE (was one findMany per candidate attempt
  // per language — the candidate loop re-queried the whole table each time).
  const existing = await db.post.findMany({ where: { websiteId }, select: { id: true, slug: true } });
  for (const lang of languages) {
    const base = slugify(input?.[lang] || slugify(tr(title, lang, defaultLanguage)) || 'post');
    slug[lang] = await uniqueSlug(base, async (candidate) =>
      existing.some((p) => p.id !== excludePostId && tr(p.slug, lang, defaultLanguage) === candidate),
    );
  }
  return slug;
}

async function assertTaxonomyInWebsite(
  kind: 'category' | 'tag',
  websiteId: number,
  ids: number[],
) {
  if (!ids.length) return;
  const rows = kind === 'category'
    ? await db.category.findMany({ where: { id: { in: ids }, websiteId }, select: { id: true } })
    : await db.tag.findMany({ where: { id: { in: ids }, websiteId }, select: { id: true } });
  if (rows.length !== new Set(ids).size) throw new ActionError(`One of the selected ${kind === 'category' ? 'categories' : 'tags'} does not belong to this website.`);
}

async function assertFeaturedImage(websiteId: number, imageId: number | null | undefined) {
  if (!imageId) return;
  const asset = await db.mediaAsset.findFirst({ where: { id: imageId, websiteId }, select: { id: true } });
  if (!asset) throw new ActionError('Featured image must come from this website\u2019s media library.');
}

// v7.1: select only the columns consumers read (was: full MediaAsset/Category/
// Tag rows incl. variants JSON on every list row — the editor blog list and
// admin lists now ship a fraction of the payload).
const postInclude = {
  categories: { select: { categoryId: true, category: { select: { id: true, name: true, slug: true } } } },
  tags: { select: { tagId: true, tag: { select: { id: true, name: true, slug: true } } } },
  author: { select: { id: true, name: true } },
  featuredImage: { select: { id: true, fileUrl: true, fileType: true, width: true, height: true, altText: true, variants: true } },
} as const;

// ── Actions ───────────────────────────────────────────────────────────────────

/** Creates a draft post for a website (F9.1). */
export async function createPost(
  websiteId: number,
  input: z.infer<typeof CreatePostSchema>
): Promise<ActionResult<Post>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ websiteId }).websiteId;
    const data = CreatePostSchema.parse(input);
    const { user, website } = await requireWebsiteAccess(wsId, 'blog', 'EDIT');
    await assertTaxonomyInWebsite('category', wsId, data.categoryIds);
    await assertTaxonomyInWebsite('tag', wsId, data.tagIds);
    await assertFeaturedImage(wsId, data.featuredImageId);
    const languages = websiteLanguages(website.languages, website.defaultLanguage);
    const slug = await resolvePostSlug(wsId, languages, website.defaultLanguage, data.slug, data.title);

    const post = await db.post.create({
      data: {
        websiteId: wsId,
        tenantId: website.tenantId,
        title: data.title as Prisma.InputJsonValue,
        slug: slug as Prisma.InputJsonValue,
        excerpt: (data.excerpt ?? {}) as Prisma.InputJsonValue,
        body: (data.body ?? {}) as Prisma.InputJsonValue,
        featuredImageId: data.featuredImageId ?? null,
        authorUserId: data.authorUserId ?? user.id,
        status: 'DRAFT',
        ...(data.seoTitle ? { seoTitle: data.seoTitle as Prisma.InputJsonValue } : {}),
        ...(data.seoDescription ? { seoDescription: data.seoDescription as Prisma.InputJsonValue } : {}),
        ...(data.seoImage !== undefined ? { seoImage: data.seoImage } : {}),
        categories: { create: data.categoryIds.map((categoryId) => ({ categoryId })) },
        tags: { create: data.tagIds.map((tagId) => ({ tagId })) },
        createdBy: user.id,
      },
      include: postInclude,
    });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'CREATE_POST', entityType: 'Post', entityId: post.id, after: { title: data.title, slug } });
    return post as unknown as Post;
  });
}

/** Updates an existing post, replacing its category/tag sets when provided. */
export async function updatePost(
  id: number,
  input: z.infer<typeof UpdatePostSchema>
): Promise<ActionResult<Post>> {
  return run(async () => {
    const postId = PostIdSchema.parse({ id }).id;
    const data = UpdatePostSchema.parse(input);
    const existing = await loadPost(postId);
    const { user, website } = await requireWebsiteAccess(existing.websiteId, 'blog', 'EDIT');
    if (data.categoryIds) await assertTaxonomyInWebsite('category', existing.websiteId, data.categoryIds);
    if (data.tagIds) await assertTaxonomyInWebsite('tag', existing.websiteId, data.tagIds);
    await assertFeaturedImage(existing.websiteId, data.featuredImageId);

    let slug: Record<string, string> | undefined;
    if (data.slug || data.title) {
      const languages = websiteLanguages(website.languages, website.defaultLanguage);
      slug = await resolvePostSlug(
        existing.websiteId, languages, website.defaultLanguage,
        data.slug ?? (existing.slug as Record<string, string>),
        (data.title ?? existing.title) as Record<string, string>,
        postId,
      );
    }

    const updated = await db.$transaction(async (tx) => {
      if (data.categoryIds) await tx.postCategory.deleteMany({ where: { postId } });
      if (data.tagIds) await tx.postTag.deleteMany({ where: { postId } });
      return tx.post.update({
        where: { id: postId },
        data: {
          ...(data.title ? { title: data.title as Prisma.InputJsonValue } : {}),
          ...(slug ? { slug: slug as Prisma.InputJsonValue } : {}),
          ...(data.excerpt ? { excerpt: data.excerpt as Prisma.InputJsonValue } : {}),
          ...(data.body ? { body: data.body as Prisma.InputJsonValue } : {}),
          ...(data.featuredImageId !== undefined ? { featuredImageId: data.featuredImageId } : {}),
          ...(data.authorUserId ? { authorUserId: data.authorUserId } : {}),
          ...(data.seoTitle ? { seoTitle: data.seoTitle as Prisma.InputJsonValue } : {}),
          ...(data.seoDescription ? { seoDescription: data.seoDescription as Prisma.InputJsonValue } : {}),
          ...(data.seoImage !== undefined ? { seoImage: data.seoImage } : {}),
          ...(data.categoryIds ? { categories: { create: data.categoryIds.map((categoryId) => ({ categoryId })) } } : {}),
          ...(data.tagIds ? { tags: { create: data.tagIds.map((tagId) => ({ tagId })) } } : {}),
        },
        include: postInclude,
      });
    });

    await logAudit({
      tenantId: website.tenantId, userId: user.id, action: 'UPDATE_POST', entityType: 'Post', entityId: postId,
      before: { title: existing.title, slug: existing.slug },
      after: { title: updated.title, slug: updated.slug },
    });
    return updated as unknown as Post;
  });
}

/** Permanently deletes a post. */
export async function deletePost(id: number): Promise<ActionResult<null>> {
  return run(async () => {
    const postId = PostIdSchema.parse({ id }).id;
    const existing = await loadPost(postId);
    const { user, website } = await requireWebsiteAccess(existing.websiteId, 'blog', 'EDIT');
    await db.$transaction([
      db.postCategory.deleteMany({ where: { postId } }),
      db.postTag.deleteMany({ where: { postId } }),
      db.post.delete({ where: { id: postId } }),
    ]);
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'DELETE_POST', entityType: 'Post', entityId: postId, before: { title: existing.title } });
    return null;
  });
}

/** Publishes a post now and patches it into the live snapshot (F9.1/F14.2). Requires Can publish. */
export async function publishPost(id: number): Promise<ActionResult<Post>> {
  return run(async () => {
    const postId = PostIdSchema.parse({ id }).id;
    const existing = await loadPost(postId);
    const { user, website } = await requirePublisher(existing.websiteId);
    await publishSingle(existing.websiteId, user.id, 'post', postId, `Published post ${postId}`);
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'PUBLISH_POST', entityType: 'Post', entityId: postId });
    const post = await db.post.findUniqueOrThrow({ where: { id: postId }, include: postInclude });
    return post as unknown as Post;
  });
}

/** Schedules a post to be published at a future date (snapshot includes it once due — F9.1). */
export async function schedulePost(
  id: number,
  publishAt: Date
): Promise<ActionResult<Post>> {
  return run(async () => {
    const parsed = SchedulePostSchema.parse({ id, publishAt });
    const existing = await loadPost(parsed.id);
    const { user, website } = await requirePublisher(existing.websiteId);
    const post = await db.post.update({
      where: { id: parsed.id },
      data: { status: 'SCHEDULED', scheduledAt: parsed.publishAt, publishedAt: parsed.publishAt },
      include: postInclude,
    });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'SCHEDULE_POST', entityType: 'Post', entityId: parsed.id, after: { publishedAt: parsed.publishAt } });
    return post as unknown as Post;
  });
}

/** Returns a paginated list of posts, optionally filtered (F9.2). */
export async function listPosts(
  websiteId: number,
  filters: z.input<typeof ListPostsFiltersSchema> = {}
): Promise<ActionResult<Post[]>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ websiteId }).websiteId;
    const f = ListPostsFiltersSchema.parse(filters ?? {});
    await requireWebsiteAccess(wsId, 'blog', 'VIEW');
    const posts = await db.post.findMany({
      where: {
        websiteId: wsId,
        ...(f.status ? { status: f.status } : {}),
        ...(f.categoryId ? { categories: { some: { categoryId: f.categoryId } } } : {}),
        ...(f.tagId ? { tags: { some: { tagId: f.tagId } } } : {}),
      },
      include: postInclude,
      orderBy: [{ publishedAt: 'desc' }, { updatedAt: 'desc' }],
      skip: (f.page - 1) * f.pageSize,
      take: f.pageSize,
    });
    return posts as unknown as Post[];
  });
}

/** Returns a single post by id (with its categories/tags/author). */
export async function getPost(id: number): Promise<ActionResult<Post>> {
  return run(async () => {
    const postId = PostIdSchema.parse({ id }).id;
    const post = await loadPost(postId);
    await requireWebsiteAccess(post.websiteId, 'blog', 'VIEW');
    const full = await db.post.findUniqueOrThrow({ where: { id: postId }, include: postInclude });
    return full as unknown as Post;
  });
}

/** Creates a blog category (slug uniquified per language). */
export async function createCategory(
  websiteId: number,
  input: z.infer<typeof CreateCategorySchema>
): Promise<ActionResult<Category>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ websiteId }).websiteId;
    const data = CreateCategorySchema.parse(input);
    const { user, website } = await requireWebsiteAccess(wsId, 'blog', 'EDIT');
    const languages = websiteLanguages(website.languages, website.defaultLanguage);
    const slug: Record<string, string> = {};
    const existingCats = await db.category.findMany({ where: { websiteId: wsId }, select: { slug: true } });
    for (const lang of languages) {
      const base = slugify(data.slug?.[lang] || slugify(tr(data.name, lang, website.defaultLanguage)) || 'category');
      slug[lang] = await uniqueSlug(base, async (candidate) =>
        existingCats.some((c) => tr(c.slug, lang, website.defaultLanguage) === candidate),
      );
    }
    const category = await db.category.create({
      data: { websiteId: wsId, tenantId: website.tenantId, name: data.name as Prisma.InputJsonValue, slug: slug as Prisma.InputJsonValue, createdBy: user.id },
    });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'CREATE_CATEGORY', entityType: 'Category', entityId: category.id, after: { name: data.name, slug } });
    return category;
  });
}

/** Creates a blog tag (slug uniquified per language). */
export async function createTag(
  websiteId: number,
  input: z.infer<typeof CreateTagSchema>
): Promise<ActionResult<Tag>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ websiteId }).websiteId;
    const data = CreateTagSchema.parse(input);
    const { user, website } = await requireWebsiteAccess(wsId, 'blog', 'EDIT');
    const languages = websiteLanguages(website.languages, website.defaultLanguage);
    const slug: Record<string, string> = {};
    const existingTags = await db.tag.findMany({ where: { websiteId: wsId }, select: { slug: true } });
    for (const lang of languages) {
      const base = slugify(data.slug?.[lang] || slugify(tr(data.name, lang, website.defaultLanguage)) || 'tag');
      slug[lang] = await uniqueSlug(base, async (candidate) =>
        existingTags.some((t) => tr(t.slug, lang, website.defaultLanguage) === candidate),
      );
    }
    const tag = await db.tag.create({
      data: { websiteId: wsId, tenantId: website.tenantId, name: data.name as Prisma.InputJsonValue, slug: slug as Prisma.InputJsonValue, createdBy: user.id },
    });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'CREATE_TAG', entityType: 'Tag', entityId: tag.id, after: { name: data.name, slug } });
    return tag;
  });
}

/** Categories for the post editor / listing filter. */
export async function listCategories(websiteId: number): Promise<ActionResult<Category[]>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ websiteId }).websiteId;
    await requireWebsiteAccess(wsId, 'blog', 'VIEW');
    return db.category.findMany({ where: { websiteId: wsId }, orderBy: { name: 'asc' } });
  });
}

/** Tags for the post editor. */
export async function listTags(websiteId: number): Promise<ActionResult<Tag[]>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ websiteId }).websiteId;
    await requireWebsiteAccess(wsId, 'blog', 'VIEW');
    return db.tag.findMany({ where: { websiteId: wsId }, orderBy: { name: 'asc' } });
  });
}
