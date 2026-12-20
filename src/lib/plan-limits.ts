import { db } from '@/lib/prisma';

function toInt(value: number | string): number {
  if (typeof value === 'number') return value;
  const n = parseInt(value, 10);
  if (isNaN(n)) throw new Error('Invalid id');
  return n;
}

export async function checkWebsiteLimit(tenantId: number | string): Promise<void> {
  const id = toInt(tenantId);
  const tenant = await db.tenant.findUnique({
    where: { id },
    include: { plan: true },
  });
  if (!tenant) throw new Error('Tenant not found');
  const count = await db.website.count({ where: { tenantId: id, status: { not: 'ARCHIVED' } } });
  if (count >= tenant.plan.maxWebsites) {
    throw new Error(`Website limit reached (${tenant.plan.maxWebsites} max on ${tenant.plan.name} plan)`);
  }
}

export async function checkPageLimit(websiteId: number | string): Promise<void> {
  const id = toInt(websiteId);
  const website = await db.website.findUnique({
    where: { id },
    include: { tenant: { include: { plan: true } } },
  });
  if (!website) throw new Error('Website not found');
  const count = await db.page.count({ where: { websiteId: id } });
  if (count >= website.tenant.plan.maxPagesPerSite) {
    throw new Error(`Page limit reached (${website.tenant.plan.maxPagesPerSite} max)`);
  }
}

export async function checkStorageLimit(
  tenantId: number | string,
  bytes: number
): Promise<void> {
  const id = toInt(tenantId);
  const tenant = await db.tenant.findUnique({
    where: { id },
    include: { plan: true },
  });
  if (!tenant) throw new Error('Tenant not found');
  const result = await db.mediaAsset.aggregate({
    where: { tenantId: id },
    _sum: { size: true },
  });
  const usedBytes = result._sum.size ?? 0;
  const limitBytes = tenant.plan.maxStorageMb * 1024 * 1024;
  if (usedBytes + bytes > limitBytes) {
    throw new Error(`Storage limit reached (${tenant.plan.maxStorageMb} MB max)`);
  }
}

export async function checkSubUserLimit(tenantId: number | string): Promise<void> {
  const id = toInt(tenantId);
  const tenant = await db.tenant.findUnique({
    where: { id },
    include: { plan: true },
  });
  if (!tenant) throw new Error('Tenant not found');
  const count = await db.user.count({ where: { tenantId: id, role: 'SUB_USER' } });
  if (count >= tenant.plan.maxSubUsers) {
    throw new Error(`Sub-user limit reached (${tenant.plan.maxSubUsers} max)`);
  }
}
