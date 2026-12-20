'use server';

import { db } from '@/lib/prisma';
import { Prisma } from '@/generated/prisma';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { logAudit } from '@/lib/audit';
import { run, requireSuperAdmin } from '@/lib/guards';
import { issueAuthToken } from '@/actions/auth';
import { sendMail, appUrl } from '@/lib/mailer';
import type { ActionResult, Tenant, AuditLog } from '@/types';
import type { Plan, Template, SectionType } from '@/generated/prisma';

// ── Schemas ───────────────────────────────────────────────────────────────────

const TenantIdSchema = z.object({ id: z.coerce.number().int().positive().safe() });
const PlanIdSchema = z.object({ id: z.coerce.number().int().positive().safe() });
const TemplateIdSchema = z.object({ id: z.coerce.number().int().positive().safe() });

const ListTenantsFiltersSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  search: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
}).optional().default({});

const UpdateTenantPlanSchema = z.object({
  tenantId: z.coerce.number().int().positive().safe(),
  planId: z.coerce.number().int().positive().safe(),
});

const CreatePlanSchema = z.object({
  name: z.string().trim().min(1),
  price: z.coerce.number().int().nonnegative().default(0),
  maxWebsites: z.coerce.number().int().positive(),
  maxPagesPerSite: z.coerce.number().int().positive(),
  maxStorageMb: z.coerce.number().int().positive(),
  maxSubUsers: z.coerce.number().int().nonnegative(),
  features: z.array(z.string()).default([]),
});

const UpdatePlanSchema = z.object({
  name: z.string().trim().min(1).optional(),
  price: z.coerce.number().int().nonnegative().optional(),
  maxWebsites: z.coerce.number().int().positive().optional(),
  maxPagesPerSite: z.coerce.number().int().positive().optional(),
  maxStorageMb: z.coerce.number().int().positive().optional(),
  maxSubUsers: z.coerce.number().int().nonnegative().optional(),
  features: z.array(z.string()).optional(),
});

const CreateTemplateSchema = z.object({
  name: z.string().trim().min(1),
  previewImage: z.string().url().optional(),
  defaultTheme: z.record(z.unknown()).optional(),
  /** Section keys this template supports; defaults to every seeded section type. */
  supportedSectionKeys: z.array(z.string()).optional(),
});

const UpdateTemplateSchema = z.object({
  name: z.string().trim().min(1).optional(),
  previewImage: z.string().url().nullable().optional(),
  defaultTheme: z.record(z.unknown()).optional(),
  supportedSectionKeys: z.array(z.string()).optional(),
});

const CreateClientSchema = z.object({
  tenantName: z.string().trim().min(1),
  name: z.string().trim().min(1),
  email: z.string().email(),
  password: z.string().min(8),
  planId: z.coerce.number().int().positive().safe(),
});

const AuditLogFiltersSchema = z.object({
  tenantId: z.coerce.number().int().positive().safe().optional(),
  entityType: z.string().trim().max(100).optional(),
  action: z.string().trim().max(100).optional(),
  userId: z.coerce.number().int().positive().safe().optional(),
  dateFrom: z.coerce.date().optional(),
  dateTo: z.coerce.date().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(50),
}).optional().default({});

// ── Helpers ───────────────────────────────────────────────────────────────────

async function supportedSectionsPayload(keys?: string[]) {
  if (keys) {
    const types = await db.sectionType.findMany({ where: { key: { in: keys } } });
    return {
      sections: types.map((t) => ({ key: t.key, variants: (t.variants as string[] | null) ?? ['default'] })),
    };
  }
  const types = await db.sectionType.findMany({ orderBy: { name: 'asc' } });
  return {
    sections: types.map((t) => ({ key: t.key, variants: (t.variants as string[] | null) ?? ['default'] })),
  };
}

const tenantInclude = {
  plan: true,
  _count: { select: { websites: true, users: true } },
} as const;

// ── Tenant actions ────────────────────────────────────────────────────────────

/** Returns a paginated list of all tenants, optionally filtered (F15.1). */
export async function listTenants(
  filters: z.input<typeof ListTenantsFiltersSchema> = {}
): Promise<ActionResult<Tenant[]>> {
  return run(async () => {
    await requireSuperAdmin();
    const f = ListTenantsFiltersSchema.parse(filters ?? {});
    const tenants = await db.tenant.findMany({
      where: {
        ...(f.status ? { status: f.status } : {}),
        ...(f.search
          ? {
              OR: [
                { name: { contains: f.search, mode: 'insensitive' as const } },
                { users: { some: { email: { contains: f.search, mode: 'insensitive' as const } } } },
              ],
            }
          : {}),
      },
      include: tenantInclude,
      orderBy: { createdAt: 'desc' },
      skip: (f.page - 1) * f.pageSize,
      take: f.pageSize,
    });
    return tenants as unknown as Tenant[];
  });
}

/** Returns a single tenant by id (with plan, users and websites for the detail page). */
export async function getTenant(id: number): Promise<ActionResult<Tenant>> {
  return run(async () => {
    await requireSuperAdmin();
    const tenantId = TenantIdSchema.parse({ id }).id;
    const tenant = await db.tenant.findUnique({
      where: { id: tenantId },
      include: { ...tenantInclude, users: { orderBy: { createdAt: 'asc' } }, websites: { orderBy: { updatedAt: 'desc' } } },
    });
    if (!tenant) throw new Error('Tenant not found.');
    return tenant as unknown as Tenant;
  });
}

/** Creates a client account (tenant + owner) — Super Admin only (F15.1). */
export async function createClientAccount(
  input: z.infer<typeof CreateClientSchema>
): Promise<ActionResult<Tenant>> {
  return run(async () => {
    const admin = await requireSuperAdmin();
    const data = CreateClientSchema.parse(input);
    const email = data.email.toLowerCase();
    if (await db.user.findUnique({ where: { email }, select: { id: true } })) {
      throw new Error('An account with this email already exists.');
    }
    const plan = await db.plan.findUnique({ where: { id: data.planId }, select: { id: true } });
    if (!plan) throw new Error('Please select a valid plan.');
    const passwordHash = await bcrypt.hash(data.password, 12);
    const tenant = await db.$transaction(async (tx) => {
      const owner = await tx.user.create({
        data: { email, passwordHash, name: data.name, role: 'CLIENT', status: 'active' },
      });
      const created = await tx.tenant.create({
        data: { name: data.tenantName, planId: plan.id, status: 'ACTIVE', ownerUserId: owner.id },
      });
      await tx.user.update({ where: { id: owner.id }, data: { tenantId: created.id } });
      return created;
    });
    const rawToken = await issueAuthToken(tenant.ownerUserId, 'email_verify', 24 * 60 * 60_000);
    await sendMail({
      to: email,
      subject: 'Verify your Project CMS email',
      text: `Welcome to Project CMS, ${data.name}.\n\nVerify your email (valid 24 hours):\n${appUrl(`/verify-email?token=${rawToken}`)}`,
    }).catch(() => undefined);
    await logAudit({ tenantId: tenant.id, userId: admin.id, action: 'CREATE_CLIENT', entityType: 'Tenant', entityId: tenant.id, after: { email, planId: data.planId } });
    return tenant;
  });
}

/** Suspends a tenant; all of its websites go into maintenance mode (F15.1). */
export async function suspendTenant(id: number): Promise<ActionResult<null>> {
  return run(async () => {
    const admin = await requireSuperAdmin();
    const tenantId = TenantIdSchema.parse({ id }).id;
    await db.$transaction(async (tx) => {
      const tenant = await tx.tenant.update({ where: { id: tenantId }, data: { status: 'SUSPENDED' } });
      const live = await tx.website.findMany({ where: { tenantId, status: { not: 'ARCHIVED' } }, select: { id: true, status: true } });
      for (const w of live) {
        await tx.website.update({ where: { id: w.id }, data: { status: 'MAINTENANCE', previousStatus: w.status } });
      }
      return tenant;
    });
    await logAudit({ tenantId, userId: admin.id, action: 'SUSPEND_TENANT', entityType: 'Tenant', entityId: tenantId, before: { status: 'ACTIVE' }, after: { status: 'SUSPENDED' } });
    return null;
  });
}

/** Reactivates a previously suspended tenant, restoring website statuses. */
export async function activateTenant(id: number): Promise<ActionResult<null>> {
  return run(async () => {
    const admin = await requireSuperAdmin();
    const tenantId = TenantIdSchema.parse({ id }).id;
    await db.$transaction(async (tx) => {
      await tx.tenant.update({ where: { id: tenantId }, data: { status: 'ACTIVE' } });
      const maintenance = await tx.website.findMany({
        where: { tenantId, status: 'MAINTENANCE' },
        select: { id: true, previousStatus: true },
      });
      for (const w of maintenance) {
        await tx.website.update({
          where: { id: w.id },
          data: { status: w.previousStatus && w.previousStatus !== 'MAINTENANCE' ? w.previousStatus : 'DRAFT', previousStatus: null },
        });
      }
    });
    await logAudit({ tenantId, userId: admin.id, action: 'ACTIVATE_TENANT', entityType: 'Tenant', entityId: tenantId, before: { status: 'SUSPENDED' }, after: { status: 'ACTIVE' } });
    return null;
  });
}

/** Changes the plan assigned to a tenant (per-client limits come from the plan — F15.2). */
export async function updateTenantPlan(
  tenantId: number,
  planId: number
): Promise<ActionResult<Tenant>> {
  return run(async () => {
    const admin = await requireSuperAdmin();
    const parsed = UpdateTenantPlanSchema.parse({ tenantId, planId });
    const before = await db.tenant.findUnique({ where: { id: parsed.tenantId }, select: { planId: true } });
    if (!before) throw new Error('Tenant not found.');
    const updated = await db.tenant.update({
      where: { id: parsed.tenantId },
      data: { planId: parsed.planId },
      include: tenantInclude,
    });
    await logAudit({
      tenantId: parsed.tenantId, userId: admin.id, action: 'UPDATE_TENANT_PLAN', entityType: 'Tenant', entityId: parsed.tenantId,
      before: { planId: before.planId }, after: { planId: parsed.planId },
    });
    return updated as unknown as Tenant;
  });
}

// ── Plan actions ──────────────────────────────────────────────────────────────

/** Creates a new subscription plan (F15.2). */
export async function createPlan(
  input: z.infer<typeof CreatePlanSchema>
): Promise<ActionResult<Plan>> {
  return run(async () => {
    const admin = await requireSuperAdmin();
    const data = CreatePlanSchema.parse(input);
    const plan = await db.plan.create({ data: { ...data, features: data.features as Prisma.InputJsonValue } });
    await logAudit({ tenantId: null, userId: admin.id, action: 'CREATE_PLAN', entityType: 'Plan', entityId: plan.id, after: { name: plan.name, maxWebsites: plan.maxWebsites } });
    return plan;
  });
}

/** Updates an existing plan's limits and features (F15.2). */
export async function updatePlan(
  id: number,
  input: z.infer<typeof UpdatePlanSchema>
): Promise<ActionResult<Plan>> {
  return run(async () => {
    const admin = await requireSuperAdmin();
    const planId = PlanIdSchema.parse({ id }).id;
    const data = UpdatePlanSchema.parse(input);
    const before = await db.plan.findUnique({ where: { id: planId } });
    if (!before) throw new Error('Plan not found.');
    const updated = await db.plan.update({
      where: { id: planId },
      data: {
        ...(data.name ? { name: data.name } : {}),
        ...(data.price !== undefined ? { price: data.price } : {}),
        ...(data.maxWebsites !== undefined ? { maxWebsites: data.maxWebsites } : {}),
        ...(data.maxPagesPerSite !== undefined ? { maxPagesPerSite: data.maxPagesPerSite } : {}),
        ...(data.maxStorageMb !== undefined ? { maxStorageMb: data.maxStorageMb } : {}),
        ...(data.maxSubUsers !== undefined ? { maxSubUsers: data.maxSubUsers } : {}),
        ...(data.features ? { features: data.features as Prisma.InputJsonValue } : {}),
      },
    });
    await logAudit({
      tenantId: null, userId: admin.id, action: 'UPDATE_PLAN', entityType: 'Plan', entityId: planId,
      before: { price: before.price, maxWebsites: before.maxWebsites, maxPagesPerSite: before.maxPagesPerSite, maxStorageMb: before.maxStorageMb, maxSubUsers: before.maxSubUsers },
      after: { price: updated.price, maxWebsites: updated.maxWebsites, maxPagesPerSite: updated.maxPagesPerSite, maxStorageMb: updated.maxStorageMb, maxSubUsers: updated.maxSubUsers },
    });
    return updated;
  });
}

/** Returns all subscription plans. */
export async function listPlans(): Promise<ActionResult<Plan[]>> {
  return run(async () => {
    await requireSuperAdmin();
    return db.plan.findMany({ orderBy: { name: 'asc' } });
  });
}

// ── Template actions ──────────────────────────────────────────────────────────

/** Creates a new website template (starts in DRAFT; defaults to all seeded section types — F15.3). */
export async function createTemplate(
  input: z.infer<typeof CreateTemplateSchema>
): Promise<ActionResult<Template>> {
  return run(async () => {
    const admin = await requireSuperAdmin();
    const data = CreateTemplateSchema.parse(input);
    const template = await db.template.create({
      data: {
        name: data.name,
        previewImage: data.previewImage ?? null,
        status: 'draft',
        defaultTheme: (data.defaultTheme ?? {}) as Prisma.InputJsonValue,
        supportedSections: (await supportedSectionsPayload(data.supportedSectionKeys)) as Prisma.InputJsonValue,
      },
    });
    await logAudit({ tenantId: null, userId: admin.id, action: 'CREATE_TEMPLATE', entityType: 'Template', entityId: template.id, after: { name: template.name } });
    return template;
  });
}

/** Updates a template's metadata (F15.3). */
export async function updateTemplate(
  id: number,
  input: z.infer<typeof UpdateTemplateSchema>
): Promise<ActionResult<Template>> {
  return run(async () => {
    const admin = await requireSuperAdmin();
    const templateId = TemplateIdSchema.parse({ id }).id;
    const data = UpdateTemplateSchema.parse(input);
    const before = await db.template.findUnique({ where: { id: templateId } });
    if (!before) throw new Error('Template not found.');
    const updated = await db.template.update({
      where: { id: templateId },
      data: {
        ...(data.name ? { name: data.name } : {}),
        ...(data.previewImage !== undefined ? { previewImage: data.previewImage } : {}),
        ...(data.defaultTheme ? { defaultTheme: data.defaultTheme as Prisma.InputJsonValue } : {}),
        ...(data.supportedSectionKeys
          ? { supportedSections: (await supportedSectionsPayload(data.supportedSectionKeys)) as Prisma.InputJsonValue }
          : {}),
      },
    });
    await logAudit({
      tenantId: null, userId: admin.id, action: 'UPDATE_TEMPLATE', entityType: 'Template', entityId: templateId,
      before: { name: before.name }, after: { name: updated.name },
    });
    return updated;
  });
}

/** Publishes a template so clients can select it (F15.3). */
export async function publishTemplate(id: number): Promise<ActionResult<Template>> {
  return setTemplateStatus(id, 'published', 'PUBLISH_TEMPLATE');
}

/** Retires a template: hidden from the picker, existing sites keep working (F15.3). */
export async function retireTemplate(id: number): Promise<ActionResult<Template>> {
  return setTemplateStatus(id, 'retired', 'RETIRE_TEMPLATE');
}

async function setTemplateStatus(id: number, status: string, action: string): Promise<ActionResult<Template>> {
  return run(async () => {
    const admin = await requireSuperAdmin();
    const templateId = TemplateIdSchema.parse({ id }).id;
    const updated = await db.template.update({ where: { id: templateId }, data: { status } });
    await logAudit({ tenantId: null, userId: admin.id, action, entityType: 'Template', entityId: templateId, after: { status } });
    return updated;
  });
}

/** Returns a single template (detail page data source). */
export async function getTemplate(id: number): Promise<ActionResult<Template>> {
  return run(async () => {
    await requireSuperAdmin();
    const templateId = TemplateIdSchema.parse({ id }).id;
    const template = await db.template.findUnique({ where: { id: templateId } });
    if (!template) throw new Error('Template not found.');
    return template;
  });
}

/** Returns all templates regardless of status. */
export async function listTemplates(): Promise<ActionResult<Template[]>> {
  return run(async () => {
    await requireSuperAdmin();
    return db.template.findMany({ orderBy: { name: 'asc' } });
  });
}

/** Section types + schemas the Super Admin manages (F15.3). */
export async function listSectionTypesAdmin(): Promise<ActionResult<SectionType[]>> {
  return run(async () => {
    await requireSuperAdmin();
    return db.sectionType.findMany({ orderBy: { name: 'asc' } });
  });
}

/** Creates/edits a section type's schema + variants (F15.3). */
export async function upsertSectionType(input: {
  key: string;
  name: string;
  contentSchema?: Record<string, unknown>;
  variants?: string[];
}): Promise<ActionResult<SectionType>> {
  return run(async () => {
    const admin = await requireSuperAdmin();
    const data = z.object({
      key: z.string().trim().min(1).regex(/^[a-z0-9-]+$/, 'Key must be lowercase letters, numbers and hyphens.'),
      name: z.string().trim().min(1),
      contentSchema: z.record(z.unknown()).optional(),
      variants: z.array(z.string()).optional(),
    }).parse(input);
    const existing = await db.sectionType.findUnique({ where: { key: data.key } });
    const type = existing
      ? await db.sectionType.update({
          where: { key: data.key },
          data: {
            name: data.name,
            ...(data.contentSchema ? { contentSchema: data.contentSchema as Prisma.InputJsonValue } : {}),
            ...(data.variants ? { variants: data.variants as Prisma.InputJsonValue } : {}),
          },
        })
      : await db.sectionType.create({
          data: {
            key: data.key,
            name: data.name,
            contentSchema: (data.contentSchema ?? { type: 'object', properties: {} }) as Prisma.InputJsonValue,
            variants: (data.variants ?? ['default']) as Prisma.InputJsonValue,
          },
        });
    await logAudit({ tenantId: null, userId: admin.id, action: existing ? 'UPDATE_SECTION_TYPE' : 'CREATE_SECTION_TYPE', entityType: 'SectionType', entityId: type.id, after: { key: type.key, name: type.name } });
    return type;
  });
}

// ── Overview & audit ──────────────────────────────────────────────────────────

export interface PlatformOverview {
  clients: number;
  activeClients: number;
  suspendedClients: number;
  websites: number;
  publishedWebsites: number;
  failedScheduledPublishes: number;
  storageByTenant: Array<{ tenantId: number; tenantName: string; usedBytes: number; limitBytes: number }>;
}

/** Platform overview aggregates for the Super Admin home (F15.5). */
export async function getPlatformOverview(): Promise<ActionResult<PlatformOverview>> {
  return run(async () => {
    await requireSuperAdmin();
    const [clients, activeClients, suspendedClients, websites, publishedWebsites, failedScheduledPublishes, tenants, usage] =
      await Promise.all([
        db.tenant.count(),
        db.tenant.count({ where: { status: 'ACTIVE' } }),
        db.tenant.count({ where: { status: 'SUSPENDED' } }),
        db.website.count(),
        db.website.count({ where: { status: 'LIVE' } }),
        db.scheduledPublish.count({ where: { status: 'FAILED' } }),
        db.tenant.findMany({ select: { id: true, name: true, plan: { select: { maxStorageMb: true } } } }),
        db.mediaAsset.groupBy({ by: ['tenantId'], _sum: { size: true } }),
      ]);
    const usedByTenant = new Map(usage.map((u) => [u.tenantId, u._sum.size ?? 0]));
    return {
      clients,
      activeClients,
      suspendedClients,
      websites,
      publishedWebsites,
      failedScheduledPublishes,
      storageByTenant: tenants.map((t) => ({
        tenantId: t.id,
        tenantName: t.name,
        usedBytes: usedByTenant.get(t.id) ?? 0,
        limitBytes: t.plan.maxStorageMb * 1024 * 1024,
      })),
    };
  });
}

/** Returns the platform-wide audit log, optionally filtered by client/user/action/date (F15.6). */
export async function getAuditLog(
  filters: z.input<typeof AuditLogFiltersSchema> = {}
): Promise<ActionResult<AuditLog[]>> {
  return run(async () => {
    await requireSuperAdmin();
    const f = AuditLogFiltersSchema.parse(filters ?? {});
    return db.auditLog.findMany({
      where: {
        ...(f.tenantId ? { tenantId: f.tenantId } : {}),
        ...(f.userId ? { userId: f.userId } : {}),
        ...(f.entityType ? { entityType: f.entityType } : {}),
        ...(f.action ? { action: { contains: f.action, mode: 'insensitive' as const } } : {}),
        ...(f.dateFrom || f.dateTo
          ? {
              timestamp: {
                ...(f.dateFrom ? { gte: f.dateFrom } : {}),
                ...(f.dateTo ? { lte: f.dateTo } : {}),
              },
            }
          : {}),
      },
      orderBy: { timestamp: 'desc' },
      skip: (f.page - 1) * f.pageSize,
      take: f.pageSize,
    });
  });
}
