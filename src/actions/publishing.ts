'use server';

import { db } from '@/lib/prisma';
import { z } from 'zod';
import { logAudit } from '@/lib/audit';
import { run, requireWebsiteAccess, requirePublisher, ActionError } from '@/lib/guards';
import { randomToken } from '@/lib/tokens';
import { publishWholeSite, publishSingle, rollbackTo } from '@/lib/snapshot';
import type { ActionResult, PublishVersion, PreviewLink, ScheduledPublish } from '@/types';

// ── Schemas ───────────────────────────────────────────────────────────────────

const WebsiteIdSchema = z.object({ websiteId: z.coerce.number().int().positive().safe() });

const SchedulePublishSchema = z.object({
  websiteId: z.coerce.number().int().positive().safe(),
  runAt: z.coerce.date(),
  target: z.enum(['website', 'page', 'post']),
  targetId: z.coerce.number().int().positive().safe().optional(),
});

const RollbackSchema = z.object({
  websiteId: z.coerce.number().int().positive().safe(),
  versionId: z.coerce.number().int().positive().safe(),
});

const PREVIEW_TTL_MS = 7 * 24 * 60 * 60_000; // F14.5: preview links expire after 7 days
const STALE_RUNNING_MS = 15 * 60_000;

// ── Actions ───────────────────────────────────────────────────────────────────

/** Publishes the whole website: snapshots the draft as a new live version (F14.2). */
export async function publishWebsite(websiteId: number): Promise<ActionResult<null>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ websiteId }).websiteId;
    const { user, website } = await requirePublisher(wsId);
    const version = await publishWholeSite(wsId, user.id, 'Website publish');
    await logAudit({
      tenantId: website.tenantId, userId: user.id, action: 'PUBLISH_WEBSITE', entityType: 'Website', entityId: wsId,
      after: { versionId: version.id, versionNumber: version.versionNumber },
    });
    return null;
  });
}

/** Publishes a single page into the live snapshot (F14.2). */
export async function publishPage(websiteId: number, pageId: number): Promise<ActionResult<null>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ websiteId }).websiteId;
    const id = z.coerce.number().int().positive().safe().parse(pageId);
    const page = await db.page.findFirst({ where: { id, websiteId: wsId }, select: { id: true } });
    if (!page) throw new ActionError('Page not found on this website.');
    const { user, website } = await requirePublisher(wsId);
    await publishSingle(wsId, user.id, 'page', id, `Published page ${id}`);
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'PUBLISH_PAGE', entityType: 'Page', entityId: id });
    return null;
  });
}

/** Sets a website's status back to DRAFT (visitors stop seeing content — F14.6). */
export async function unpublishWebsite(websiteId: number): Promise<ActionResult<null>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ websiteId }).websiteId;
    const { user, website } = await requirePublisher(wsId);
    await db.website.update({
      where: { id: wsId },
      data: { status: 'DRAFT', previousStatus: website.status === 'DRAFT' ? website.previousStatus : website.status },
    });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'UNPUBLISH_WEBSITE', entityType: 'Website', entityId: wsId, before: { status: website.status }, after: { status: 'DRAFT' } });
    return null;
  });
}

/** Schedules a future publish for a website, page, or post (F14.3). */
export async function schedulePublish(
  websiteId: number,
  runAt: Date,
  target: 'website' | 'page' | 'post',
  targetId?: string | number
): Promise<ActionResult<ScheduledPublish>> {
  return run(async () => {
    const parsed = SchedulePublishSchema.parse({
      websiteId,
      runAt,
      target,
      targetId: targetId === undefined || targetId === '' ? undefined : Number(targetId),
    });
    const { user, website } = await requirePublisher(parsed.websiteId);
    if (parsed.target === 'page') {
      const page = parsed.targetId ? await db.page.findFirst({ where: { id: parsed.targetId, websiteId: parsed.websiteId }, select: { id: true } }) : null;
      if (!page) throw new ActionError('Choose a page on this website to schedule.');
    }
    if (parsed.target === 'post') {
      const post = parsed.targetId ? await db.post.findFirst({ where: { id: parsed.targetId, websiteId: parsed.websiteId }, select: { id: true } }) : null;
      if (!post) throw new ActionError('Choose a post on this website to schedule.');
    }
    const scheduled = await db.scheduledPublish.create({
      data: {
        websiteId: parsed.websiteId,
        tenantId: website.tenantId,
        target: parsed.target,
        targetId: parsed.targetId ?? null,
        runAt: parsed.runAt,
        status: 'PENDING',
        createdBy: user.id,
      },
    });
    await logAudit({
      tenantId: website.tenantId, userId: user.id, action: 'SCHEDULE_PUBLISH', entityType: 'ScheduledPublish', entityId: scheduled.id,
      after: { target: parsed.target, targetId: parsed.targetId ?? null, runAt: parsed.runAt },
    });
    return scheduled;
  });
}

/** Lists scheduled publishes for a website (newest first). */
export async function listScheduledPublishes(websiteId: number): Promise<ActionResult<ScheduledPublish[]>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ websiteId }).websiteId;
    await requireWebsiteAccess(wsId, null, 'VIEW');
    // v7.1: recent-first cap (was unbounded).
    return db.scheduledPublish.findMany({ where: { websiteId: wsId }, orderBy: { runAt: 'desc' }, take: 200 });
  });
}

/** Cancels a pending scheduled publish. */
export async function cancelScheduledPublish(id: number): Promise<ActionResult<null>> {
  return run(async () => {
    const scheduledId = z.coerce.number().int().positive().safe().parse(id);
    const existing = await db.scheduledPublish.findUnique({ where: { id: scheduledId } });
    if (!existing) throw new ActionError('Scheduled publish not found.');
    const { user, website } = await requirePublisher(existing.websiteId);
    if (existing.status !== 'PENDING') throw new ActionError('Only pending schedules can be cancelled.');
    await db.scheduledPublish.delete({ where: { id: scheduledId } });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'CANCEL_SCHEDULED_PUBLISH', entityType: 'ScheduledPublish', entityId: scheduledId });
    return null;
  });
}

/**
 * Runs every due scheduled publish (F14.3). Call from a cron route
 * (src/app/api/cron/publishes/route.ts) or on an interval. Each row is claimed
 * (PENDING → RUNNING) before publishing so concurrent runners don't double-run;
 * a stale RUNNING row (crashed runner) is retried after 15 minutes and a row
 * that throws is marked FAILED for the Super Admin overview (F15.5).
 */
export async function runDueScheduledPublishes(): Promise<ActionResult<{ ran: number; failed: number }>> {
  return run(async () => {
    const now = new Date();
    const due = await db.scheduledPublish.findMany({
      where: {
        OR: [
          { status: 'PENDING', runAt: { lte: now } },
          { status: 'RUNNING', runAt: { lte: new Date(now.getTime() - STALE_RUNNING_MS) } },
        ],
      },
      orderBy: { runAt: 'asc' },
      take: 50,
    });
    let ran = 0;
    let failed = 0;
    for (const job of due) {
      const claim = await db.scheduledPublish.updateMany({
        where: { id: job.id, status: job.status },
        data: { status: 'RUNNING' },
      });
      if (claim.count === 0) continue;
      try {
        const publishedBy = job.createdBy ?? (await db.user.findFirst({ where: { tenantId: job.tenantId, role: 'CLIENT' }, select: { id: true } }))?.id;
        if (!publishedBy) throw new Error('No publisher available for this website.');
        if (job.target === 'page' && job.targetId) {
          await publishSingle(job.websiteId, publishedBy, 'page', job.targetId, 'Scheduled page publish');
        } else if (job.target === 'post' && job.targetId) {
          await db.post.update({ where: { id: job.targetId }, data: { status: 'PUBLISHED', publishedAt: (await db.post.findUnique({ where: { id: job.targetId }, select: { publishedAt: true } }))?.publishedAt ?? now } }).catch(() => undefined);
          await publishSingle(job.websiteId, publishedBy, 'post', job.targetId, 'Scheduled post publish');
        } else {
          await publishWholeSite(job.websiteId, publishedBy, 'Scheduled website publish');
        }
        await db.scheduledPublish.update({ where: { id: job.id }, data: { status: 'DONE' } });
        await logAudit({
          tenantId: job.tenantId, userId: publishedBy, action: 'SCHEDULED_PUBLISH_COMPLETE',
          entityType: 'ScheduledPublish', entityId: job.id, after: { target: job.target, targetId: job.targetId },
        });
        ran++;
      } catch (e) {
        failed++;
        await db.scheduledPublish.update({ where: { id: job.id }, data: { status: 'FAILED' } }).catch(() => undefined);
        console.error(`[publishing] scheduled publish ${job.id} failed`, e);
      }
    }
    return { ran, failed };
  });
}

/** Rolls a website back to a previously saved version (re-published as a new version — F14.4). */
export async function rollbackToVersion(
  websiteId: number,
  versionId: number
): Promise<ActionResult<null>> {
  return run(async () => {
    const parsed = RollbackSchema.parse({ websiteId, versionId });
    const { user, website } = await requirePublisher(parsed.websiteId);
    const version = await rollbackTo(parsed.websiteId, user.id, parsed.versionId);
    await logAudit({
      tenantId: website.tenantId, userId: user.id, action: 'ROLLBACK_VERSION', entityType: 'Website', entityId: parsed.websiteId,
      after: { toVersionId: parsed.versionId, newVersionId: version.id, newVersionNumber: version.versionNumber },
    });
    return null;
  });
}

/** Returns the publish version history for a website (the last 10 are previewable/restorable — F14.4). */
export async function listVersions(websiteId: number): Promise<ActionResult<PublishVersion[]>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ websiteId }).websiteId;
    await requireWebsiteAccess(wsId, null, 'VIEW');
    return db.publishVersion.findMany({
      where: { websiteId: wsId },
      orderBy: { versionNumber: 'desc' },
      take: 10,
    });
  });
}

/** Generates a time-limited preview link for a website's draft (7 days — F14.5). */
export async function createPreviewLink(websiteId: number): Promise<ActionResult<PreviewLink>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ websiteId }).websiteId;
    const { user, website } = await requireWebsiteAccess(wsId, 'pages', 'VIEW');
    const link = await db.previewLink.create({
      data: {
        websiteId: wsId,
        tenantId: website.tenantId,
        token: randomToken(32),
        expiresAt: new Date(Date.now() + PREVIEW_TTL_MS),
        createdBy: user.id,
      },
    });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'CREATE_PREVIEW_LINK', entityType: 'PreviewLink', entityId: link.id, after: { expiresAt: link.expiresAt } });
    return link;
  });
}

/** Revokes a preview link. */
export async function revokePreviewLink(id: number): Promise<ActionResult<null>> {
  return run(async () => {
    const linkId = z.coerce.number().int().positive().safe().parse(id);
    const existing = await db.previewLink.findUnique({ where: { id: linkId } });
    if (!existing) throw new ActionError('Preview link not found.');
    const { user, website } = await requireWebsiteAccess(existing.websiteId, 'pages', 'VIEW');
    await db.previewLink.delete({ where: { id: linkId } });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'REVOKE_PREVIEW_LINK', entityType: 'PreviewLink', entityId: linkId });
    return null;
  });
}

/** Puts a website into maintenance mode (shows a holding page — F14.6). */
export async function enableMaintenanceMode(websiteId: number): Promise<ActionResult<null>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ websiteId }).websiteId;
    const { user, website } = await requirePublisher(wsId);
    if (website.status === 'ARCHIVED') throw new ActionError('Restore the website from archive first.');
    await db.website.update({
      where: { id: wsId },
      data: { status: 'MAINTENANCE', previousStatus: website.status },
    });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'ENABLE_MAINTENANCE_MODE', entityType: 'Website', entityId: wsId, before: { status: website.status }, after: { status: 'MAINTENANCE' } });
    return null;
  });
}

/** Takes a website out of maintenance mode (restores its previous live/draft status — F14.6). */
export async function disableMaintenanceMode(websiteId: number): Promise<ActionResult<null>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ websiteId }).websiteId;
    const { user, website } = await requirePublisher(wsId);
    const restored = website.previousStatus && website.previousStatus !== 'MAINTENANCE' ? website.previousStatus : 'DRAFT';
    await db.website.update({ where: { id: wsId }, data: { status: restored, previousStatus: null } });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'DISABLE_MAINTENANCE_MODE', entityType: 'Website', entityId: wsId, before: { status: 'MAINTENANCE' }, after: { status: restored } });
    return null;
  });
}
