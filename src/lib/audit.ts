import { db } from '@/lib/prisma';
import { Prisma } from '@/generated/prisma';
import { getRequestIp } from '@/lib/guards';

interface AuditParams {
  /// Null for platform-level entries (plans, templates) — see AuditLog.tenantId.
  tenantId: number | string | null;
  userId: number | string;
  action: string;
  entityType: string;
  entityId: number | string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  ip?: string;
}

/** Coerces an id that may be a string representation of an integer to a number. */
function toInt(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return value;
  const n = parseInt(value, 10);
  return isNaN(n) ? null : n;
}

/** Writes an audit entry (F1.5). Falls back to the request IP when none is given. Never throws. */
export async function logAudit(params: AuditParams): Promise<void> {
  try {
    params.ip ??= await getRequestIp();
    await write(params);
  } catch (e) {
    console.error('[audit] failed to write entry', e);
  }
}

async function write(params: AuditParams): Promise<void> {
  const tenantId = toInt(params.tenantId);
  const userId = toInt(params.userId) ?? 0;
  const entityId = toInt(params.entityId) ?? 0;
  await db.auditLog.create({
    data: {
      tenantId,
      userId,
      action: params.action,
      entityType: params.entityType,
      entityId,
      before: params.before !== undefined ? (params.before as Prisma.InputJsonValue) : Prisma.DbNull,
      after: params.after !== undefined ? (params.after as Prisma.InputJsonValue) : Prisma.DbNull,
      ip: params.ip ?? null,
      timestamp: new Date(),
    },
  });
}
