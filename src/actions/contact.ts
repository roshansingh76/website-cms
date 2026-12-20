'use server';

import { db } from '@/lib/prisma';
import { Prisma } from '@/generated/prisma';
import { z } from 'zod';
import { logAudit } from '@/lib/audit';
import { run, requireWebsiteAccess, ActionError } from '@/lib/guards';
import type { ActionResult, Location } from '@/types';

// ── Schemas ───────────────────────────────────────────────────────────────────

const OpeningHoursSchema = z.record(z.string().max(60), z.string().max(200));

const CreateLocationSchema = z.object({
  name: z.record(z.string().min(2).max(10), z.string().max(500)),
  address: z.record(z.string().min(2).max(10), z.string().max(2000)),
  phones: z.array(z.string().trim().min(3).max(40)).default([]),
  emails: z.array(z.string().email()).default([]),
  openingHours: OpeningHoursSchema.optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  isPrimary: z.boolean().default(false),
  order: z.number().int().nonnegative().default(0),
});

const UpdateLocationSchema = z.object({
  name: z.record(z.string().min(2).max(10), z.string().max(500)).optional(),
  address: z.record(z.string().min(2).max(10), z.string().max(2000)).optional(),
  phones: z.array(z.string().trim().min(3).max(40)).optional(),
  emails: z.array(z.string().email()).optional(),
  openingHours: OpeningHoursSchema.optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  isPrimary: z.boolean().optional(),
  order: z.number().int().nonnegative().optional(),
});

const LocationIdSchema = z.object({ id: z.coerce.number().int().positive().safe() });
const WebsiteIdSchema = z.object({ websiteId: z.coerce.number().int().positive().safe() });

const ReorderLocationsSchema = z.object({
  websiteId: z.coerce.number().int().positive().safe(),
  locationIds: z.array(z.coerce.number().int().positive().safe()),
});

// ── Helpers ───────────────────────────────────────────────────────────────────

async function loadLocation(id: number) {
  const location = await db.location.findUnique({ where: { id: LocationIdSchema.parse({ id }).id } });
  if (!location) throw new ActionError('Location not found.');
  return location;
}

/** Exactly one primary location per website (F10.2). */
async function clearOtherPrimaries(tx: Prisma.TransactionClient, websiteId: number, exceptId?: number) {
  await tx.location.updateMany({
    where: { websiteId, ...(exceptId ? { id: { not: exceptId } } : {}) },
    data: { isPrimary: false },
  });
}

// ── Actions ───────────────────────────────────────────────────────────────────

/** Creates a new office or branch location for a website (F10.1). */
export async function createLocation(
  websiteId: number,
  input: z.infer<typeof CreateLocationSchema>
): Promise<ActionResult<Location>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ websiteId }).websiteId;
    const data = CreateLocationSchema.parse(input);
    const { user, website } = await requireWebsiteAccess(wsId, 'contact', 'EDIT');
    const location = await db.$transaction(async (tx) => {
      if (data.isPrimary) await clearOtherPrimaries(tx, wsId);
      return tx.location.create({
        data: {
          websiteId: wsId,
          tenantId: website.tenantId,
          name: data.name as Prisma.InputJsonValue,
          address: data.address as Prisma.InputJsonValue,
          phones: data.phones as Prisma.InputJsonValue,
          emails: data.emails as Prisma.InputJsonValue,
          openingHours: (data.openingHours ?? {}) as Prisma.InputJsonValue,
          latitude: data.latitude ?? null,
          longitude: data.longitude ?? null,
          isPrimary: data.isPrimary,
          order: data.order,
          createdBy: user.id,
        },
      });
    });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'CREATE_LOCATION', entityType: 'Location', entityId: location.id, after: { name: data.name, isPrimary: data.isPrimary } });
    return location;
  });
}

/** Updates an existing location's details. */
export async function updateLocation(
  id: number,
  input: z.infer<typeof UpdateLocationSchema>
): Promise<ActionResult<Location>> {
  return run(async () => {
    const locationId = LocationIdSchema.parse({ id }).id;
    const data = UpdateLocationSchema.parse(input);
    const existing = await loadLocation(locationId);
    const { user, website } = await requireWebsiteAccess(existing.websiteId, 'contact', 'EDIT');
    const updated = await db.$transaction(async (tx) => {
      if (data.isPrimary) await clearOtherPrimaries(tx, existing.websiteId, locationId);
      return tx.location.update({
        where: { id: locationId },
        data: {
          ...(data.name ? { name: data.name as Prisma.InputJsonValue } : {}),
          ...(data.address ? { address: data.address as Prisma.InputJsonValue } : {}),
          ...(data.phones ? { phones: data.phones as Prisma.InputJsonValue } : {}),
          ...(data.emails ? { emails: data.emails as Prisma.InputJsonValue } : {}),
          ...(data.openingHours ? { openingHours: data.openingHours as Prisma.InputJsonValue } : {}),
          ...(data.latitude !== undefined ? { latitude: data.latitude } : {}),
          ...(data.longitude !== undefined ? { longitude: data.longitude } : {}),
          ...(data.isPrimary !== undefined ? { isPrimary: data.isPrimary } : {}),
          ...(data.order !== undefined ? { order: data.order } : {}),
        },
      });
    });
    await logAudit({
      tenantId: website.tenantId, userId: user.id, action: 'UPDATE_LOCATION', entityType: 'Location', entityId: locationId,
      before: { name: existing.name, isPrimary: existing.isPrimary },
      after: { name: updated.name, isPrimary: updated.isPrimary },
    });
    return updated;
  });
}

/** Removes a location from a website. */
export async function deleteLocation(id: number): Promise<ActionResult<null>> {
  return run(async () => {
    const locationId = LocationIdSchema.parse({ id }).id;
    const existing = await loadLocation(locationId);
    const { user, website } = await requireWebsiteAccess(existing.websiteId, 'contact', 'EDIT');
    await db.location.delete({ where: { id: locationId } });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'DELETE_LOCATION', entityType: 'Location', entityId: locationId, before: { name: existing.name } });
    return null;
  });
}

/** Returns all locations for a website, ordered by the order field. */
export async function listLocations(websiteId: number): Promise<ActionResult<Location[]>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ websiteId }).websiteId;
    await requireWebsiteAccess(wsId, 'contact', 'VIEW');
    return db.location.findMany({ where: { websiteId: wsId }, orderBy: { order: 'asc' } });
  });
}

/** Reorders locations by assigning each id its index as the new order. */
export async function reorderLocations(
  websiteId: number,
  locationIds: number[]
): Promise<ActionResult<null>> {
  return run(async () => {
    const parsed = ReorderLocationsSchema.parse({ websiteId, locationIds });
    const { user, website } = await requireWebsiteAccess(parsed.websiteId, 'contact', 'EDIT');
    await db.$transaction(async (tx) => {
      for (const [index, locationId] of parsed.locationIds.entries()) {
        const exists = await tx.location.findFirst({ where: { id: locationId, websiteId: parsed.websiteId }, select: { id: true } });
        if (!exists) throw new ActionError('One of the locations does not belong to this website.');
        await tx.location.update({ where: { id: locationId }, data: { order: index } });
      }
    });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'REORDER_LOCATIONS', entityType: 'Website', entityId: parsed.websiteId, after: { locationIds: parsed.locationIds } });
    return null;
  });
}
