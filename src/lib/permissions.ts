import { db } from '@/lib/prisma';
import type { SessionUser, ModuleKey } from '@/types';

export function isSuperAdmin(user: SessionUser): boolean {
  return user.role === 'SUPER_ADMIN';
}

export async function isClientOwner(
  user: SessionUser,
  websiteId: number
): Promise<boolean> {
  if (isSuperAdmin(user)) return false;
  const website = await db.website.findUnique({ where: { id: websiteId } });
  if (!website) return false;
  return website.tenantId === user.tenantId && user.role === 'CLIENT';
}

export async function hasModuleAccess(
  user: SessionUser,
  websiteId: number,
  moduleKey: ModuleKey,
  required: 'NONE' | 'VIEW' | 'EDIT'
): Promise<boolean> {
  if (isSuperAdmin(user)) return required !== 'EDIT';
  if (await isClientOwner(user, websiteId)) return true;
  if (user.role !== 'SUB_USER') return false;
  const access = await db.siteAccess.findUnique({
    where: { userId_websiteId: { userId: user.id, websiteId } },
  });
  if (!access) return false;
  const perms = access.permissions as Record<string, string>;
  const level = perms[moduleKey] ?? 'NONE';
  if (required === 'NONE') return true;
  if (required === 'VIEW') return level === 'VIEW' || level === 'EDIT';
  return level === 'EDIT';
}

export async function canPublish(
  user: SessionUser,
  websiteId: number
): Promise<boolean> {
  if (isSuperAdmin(user)) return false;
  if (await isClientOwner(user, websiteId)) return true;
  const access = await db.siteAccess.findUnique({
    where: { userId_websiteId: { userId: user.id, websiteId } },
  });
  return access?.canPublish ?? false;
}
