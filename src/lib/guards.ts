import { cache } from 'react';
import { headers } from 'next/headers';
import { auth } from '@/lib/auth';
import { db } from '@/lib/prisma';
import type { ActionResult, ModuleKey, SessionUser } from '@/types';
import type { Website } from '@/generated/prisma';
import { parseStringId } from '@/lib/ids';

/** Thrown for expected failures; its message is safe to show to the user. */
export class ActionError extends Error {}

export type AccessLevel = 'VIEW' | 'EDIT';

/** Converts a string session ID to the integer Prisma expects. Returns 0 on parse failure. */
export function numId(id: string | number | null | undefined): number {
  if (id === null || id === undefined || id === '') return 0;
  if (typeof id === 'number') return isNaN(id) ? 0 : id;
  const n = parseInt(id, 10);
  return isNaN(n) ? 0 : n;
}

// ── REDESIGN: per-request cached loaders ─────────────────────────────────────
// THE main speed fix. React cache() memoizes per request (one render/action),
// so layout + page + every guard that asks "who is signed in?" / "load this
// website" share ONE database query instead of repeating it 3–5 times.
// Freshness is unchanged: the cache lives only for the current request, and
// role/status/permission changes still apply on the very next request.
const getDbUserById = cache(async (id: number) =>
  db.user.findUnique({ where: { id }, include: { tenant: true } }),
);

const loadCurrent = cache(async (): Promise<{ user: SessionUser | null; inactive: boolean }> => {
  const session = await auth();
  const idStr = parseStringId((session?.user as { id?: unknown } | undefined)?.id);
  if (!idStr) return { user: null, inactive: false };
  const id = parseInt(idStr, 10);
  if (isNaN(id)) return { user: null, inactive: false };
  const user = await getDbUserById(id);
  if (!user) return { user: null, inactive: false };
  if (user.status !== 'active') return { user: null, inactive: true };
  if (user.tenant && user.tenant.status === 'SUSPENDED') return { user: null, inactive: true };
  return {
    inactive: false,
    user: {
      id: user.id, // REDESIGN v3: numeric (see types/index.ts)
      email: user.email,
      name: user.name,
      role: user.role,
      tenantId: user.tenantId ?? null,
    },
  };
});

/**
 * For layouts/pages: the signed-in user (fresh from DB, cached per request)
 * or null. Use this instead of calling auth() and then a server action.
 */
export async function getCurrentUser(): Promise<SessionUser | null> {
  return (await loadCurrent()).user;
}

/**
 * Loads the signed-in user fresh from the database on every request, so role,
 * status and permission changes apply on the next request (F1.4).
 * (Now backed by the per-request cache above — same semantics, far fewer queries.)
 */
export async function requireUser(): Promise<SessionUser> {
  const { user, inactive } = await loadCurrent();
  if (!user) throw new ActionError(inactive ? 'Your account is not active.' : 'You must be signed in.');
  return user;
}

export async function requireSuperAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (user.role !== 'SUPER_ADMIN') throw new ActionError('Super Admin access required.');
  return user;
}

/** The account owner (Client role) of a tenant. */
export async function requireClient(): Promise<SessionUser & { tenantId: number }> {
  const user = await requireUser();
  if (user.role !== 'CLIENT' || !user.tenantId) throw new ActionError('Only the account owner can do this.');
  return user as SessionUser & { tenantId: number };
}

const getCachedWebsite = cache(async (websiteId: number) =>
  db.website.findUnique({ where: { id: websiteId } }),
);

const getCachedSiteAccess = cache(async (userId: number, websiteId: number) =>
  db.siteAccess.findUnique({ where: { userId_websiteId: { userId, websiteId } } }),
);

async function loadWebsite(websiteId: number): Promise<Website> {
  const website = await getCachedWebsite(websiteId);
  if (!website) throw new ActionError('Website not found.');
  return website;
}

/**
 * What the sidebar/layouts need in ONE cached pass: current user + website +
 * effective permissions for this website (null permissions = full access for
 * CLIENT owner; SUPER_ADMIN gets VIEW-all). Returns null when the user has
 * no access at all (layouts then redirect to their home).
 */
export async function getWebsiteContext(
  websiteId: number,
): Promise<{
  user: SessionUser;
  website: Website;
  permissions: Record<ModuleKey, 'NONE' | 'VIEW' | 'EDIT'> | null;
  canPublish: boolean;
} | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  const website = await getCachedWebsite(websiteId);
  if (!website) return null;
  if (user.role === 'SUPER_ADMIN') {
    return { user, website, permissions: null, canPublish: false };
  }
  if (website.tenantId !== numId(user.tenantId)) return null;
  if (user.role === 'CLIENT') {
    return { user, website, permissions: null, canPublish: true };
  }
  const access = await getCachedSiteAccess(numId(user.id), websiteId);
  if (!access) return null;
  return {
    user,
    website,
    permissions: access.permissions as Record<ModuleKey, 'NONE' | 'VIEW' | 'EDIT'>,
    canPublish: access.canPublish ?? false,
  };
}

/**
 * Checks access to a module of a website.
 * - Super Admin: VIEW only (read-only support view), never EDIT.
 * - Client: everything in their own tenant.
 * - Sub User: per-module level from SiteAccess. `module = null` means "any access to the site".
 */
export async function requireWebsiteAccess(
  websiteId: number,
  module: ModuleKey | null,
  level: AccessLevel,
): Promise<{ user: SessionUser; website: Website }> {
  // User and website are independent — load them in parallel (was sequential).
  const [user, website] = await Promise.all([requireUser(), loadWebsite(websiteId)]);

  if (user.role === 'SUPER_ADMIN') {
    if (level === 'EDIT') throw new ActionError('Super Admins have read-only access to client content.');
    return { user, website };
  }
  if (website.tenantId !== numId(user.tenantId)) throw new ActionError('Website not found.');
  if (user.role === 'CLIENT') return { user, website };

  const access = await getCachedSiteAccess(numId(user.id), websiteId);
  if (!access) throw new ActionError('You do not have access to this website.');
  if (module === null) return { user, website };
  const perm = ((access.permissions ?? {}) as Record<string, string>)[module] ?? 'NONE';
  const ok = level === 'VIEW' ? perm === 'VIEW' || perm === 'EDIT' : perm === 'EDIT';
  if (!ok) throw new ActionError(`You need ${level.toLowerCase()} access to ${module}.`);
  return { user, website };
}

/** Owner-only operations on a website (delete, languages, API keys, sub users). */
export async function requireWebsiteOwner(websiteId: number): Promise<{ user: SessionUser & { tenantId: number }; website: Website }> {
  const [user, website] = await Promise.all([requireClient(), loadWebsite(websiteId)]);
  if (website.tenantId !== numId(user.tenantId)) throw new ActionError('Website not found.');
  return { user, website };
}

/** Publish, schedule, unpublish, roll back: Client, or Sub User with Can publish. */
export async function requirePublisher(websiteId: number): Promise<{ user: SessionUser; website: Website }> {
  const [user, website] = await Promise.all([requireUser(), loadWebsite(websiteId)]);
  if (user.role === 'SUPER_ADMIN') throw new ActionError('Super Admins cannot publish client websites.');
  if (website.tenantId !== numId(user.tenantId)) throw new ActionError('Website not found.');
  if (user.role === 'CLIENT') return { user, website };
  const access = await getCachedSiteAccess(numId(user.id), websiteId);
  if (!access?.canPublish) throw new ActionError('You do not have permission to publish.');
  return { user, website };
}

export async function getRequestIp(): Promise<string | undefined> {
  try {
    const h = await headers();
    return h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip') || undefined;
  } catch {
    return undefined;
  }
}

/** Wraps an action body: returns `{ success, data }` or a user-safe error. */
export async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { success: true, data: await fn() };
  } catch (e) {
    if (e instanceof ActionError) return { success: false, error: e.message };
    if (e && typeof e === 'object' && 'issues' in e) {
      const issues = (e as { issues: { path: (string | number)[]; message: string }[] }).issues;
      return { success: false, error: issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ') };
    }
    if (e instanceof Error && /limit reached/i.test(e.message)) return { success: false, error: e.message };
    console.error(e);
    return { success: false, error: 'Something went wrong. Please try again.' };
  }
}
