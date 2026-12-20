'use server';

import { db } from '@/lib/prisma';
import { Prisma } from '@/generated/prisma';
import { z } from 'zod';
import { logAudit } from '@/lib/audit';
import { run, requireWebsiteAccess, ActionError } from '@/lib/guards';
import { slugify } from '@/lib/slug';
import { tr } from '@/lib/i18n';
import type { ActionResult, Form, FormSubmission } from '@/types';

// ── Schemas ───────────────────────────────────────────────────────────────────

/**
 * Canonical field shape stored on Form.fields — exactly what src/lib/form-submit.ts
 * validates submissions against. The builder UI historically sent a looser shape
 * ({label, type:'tel'}, options as a record), so normalizeFormFields() below
 * accepts both and always stores the canonical form (F11.1/F11.2).
 */
const FIELD_TYPES = ['text', 'email', 'phone', 'number', 'textarea', 'select', 'checkbox', 'radio', 'date', 'file'] as const;
type FieldType = (typeof FIELD_TYPES)[number];

const FormOptionSchema = z.object({
  value: z.string().min(1),
  label: z.record(z.string().min(2).max(10), z.string()),
});

const FormFieldInputSchema = z.object({
  id: z.string().trim().min(1).max(80).optional(),
  label: z.record(z.string().min(2).max(10), z.string()),
  type: z.string().min(1),
  required: z.boolean().default(false),
  placeholder: z.record(z.string().min(2).max(10), z.string()).optional(),
  options: z.unknown().optional(),
});

const CreateFormSchema = z.object({
  name: z.string().trim().min(1),
  fields: z.array(FormFieldInputSchema).min(1),
  notifyEmails: z.array(z.string().email()).default([]),
  successMessage: z.record(z.string().min(2).max(10), z.string()).optional(),
  captchaEnabled: z.boolean().default(true),
  redirectPageId: z.coerce.number().int().positive().safe().nullable().optional(),
});

const UpdateFormSchema = z.object({
  name: z.string().trim().min(1).optional(),
  fields: z.array(FormFieldInputSchema).min(1).optional(),
  notifyEmails: z.array(z.string().email()).optional(),
  successMessage: z.record(z.string().min(2).max(10), z.string()).optional(),
  captchaEnabled: z.boolean().optional(),
  redirectPageId: z.coerce.number().int().positive().safe().nullable().optional(),
});

const FormIdSchema = z.object({ id: z.coerce.number().int().positive().safe() });
const WebsiteIdSchema = z.object({ websiteId: z.coerce.number().int().positive().safe() });

const GetSubmissionsFiltersSchema = z.object({
  isRead: z.boolean().optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
}).optional().default({});

// ── Helpers ───────────────────────────────────────────────────────────────────

type Translatable = Record<string, string>;

function normalizeOptions(raw: unknown, fallbackLang: string): Array<{ value: string; label: Translatable }> | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (Array.isArray(raw)) {
    const parsed = z.array(z.union([z.string(), FormOptionSchema])).safeParse(raw);
    if (!parsed.success) throw new ActionError('Field options are invalid.');
    return parsed.data.map((o) => (typeof o === 'string' ? { value: slugify(o), label: { [fallbackLang]: o } } : o));
  }
  // Legacy builder shape: { en: ["Option A", "Option B"] }
  if (typeof raw === 'object') {
    const record = raw as Record<string, unknown>;
    const values = (record[fallbackLang] ?? Object.values(record).find(Array.isArray)) as string[] | undefined;
    if (Array.isArray(values)) {
      return values.map((v) => ({ value: slugify(String(v)), label: { [fallbackLang]: String(v) } }));
    }
  }
  return undefined;
}

function normalizeFormFields(
  fields: z.infer<typeof FormFieldInputSchema>[],
  existing?: Array<Record<string, unknown>>,
): Array<Record<string, unknown>> {
  const usedIds = new Set<string>();
  return fields.map((field, index) => {
    const rawType = field.type === 'tel' ? 'phone' : field.type;
    if (!(FIELD_TYPES as readonly string[]).includes(rawType)) {
      throw new ActionError(`Unsupported field type “${field.type}”. Allowed: ${FIELD_TYPES.join(', ')}.`);
    }
    const fallbackLang = Object.keys(field.label)[0] ?? 'en';
    const existingField = existing?.[index];
    const baseId = field.id ?? (existingField?.id as string | undefined) ?? slugify(tr(field.label, fallbackLang, fallbackLang)) ?? `field-${index + 1}`;
    let id = slugify(baseId) || `field-${index + 1}`;
    let n = 2;
    while (usedIds.has(id)) id = `${slugify(baseId)}-${n++}`;
    usedIds.add(id);
    const options = normalizeOptions(field.options, fallbackLang);
    if (['select', 'radio', 'checkbox'].includes(rawType) && options && options.length === 0) {
      throw new ActionError('Choice fields need at least one option.');
    }
    return {
      id,
      label: field.label,
      type: rawType as FieldType,
      required: field.required,
      ...(field.placeholder ? { placeholder: field.placeholder } : {}),
      ...(options?.length ? { options } : {}),
    };
  });
}

async function loadForm(id: number) {
  const form = await db.form.findUnique({ where: { id: FormIdSchema.parse({ id }).id } });
  if (!form) throw new ActionError('Form not found.');
  return form;
}

function csvCell(value: unknown): string {
  const text = value == null ? '' : Array.isArray(value) ? value.join('; ') : typeof value === 'object' ? ((value as { name?: string }).name ?? JSON.stringify(value)) : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// ── Actions ───────────────────────────────────────────────────────────────────

/** Creates a form for a website (fields normalized to the form-submit.ts shape). */
export async function createForm(
  websiteId: number,
  input: z.infer<typeof CreateFormSchema>
): Promise<ActionResult<Form>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ websiteId }).websiteId;
    const data = CreateFormSchema.parse(input);
    const { user, website } = await requireWebsiteAccess(wsId, 'forms', 'EDIT');
    if (data.redirectPageId) {
      const page = await db.page.findFirst({ where: { id: data.redirectPageId, websiteId: wsId }, select: { id: true } });
      if (!page) throw new ActionError('Redirect page does not belong to this website.');
    }
    const form = await db.form.create({
      data: {
        websiteId: wsId,
        tenantId: website.tenantId,
        name: data.name,
        fields: normalizeFormFields(data.fields) as Prisma.InputJsonValue,
        notifyEmails: data.notifyEmails as Prisma.InputJsonValue,
        successMessage: (data.successMessage ?? {}) as Prisma.InputJsonValue,
        captchaEnabled: data.captchaEnabled,
        redirectPageId: data.redirectPageId ?? null,
        createdBy: user.id,
      },
    });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'CREATE_FORM', entityType: 'Form', entityId: form.id, after: { name: form.name, fields: (form.fields as unknown[]).length } });
    return form;
  });
}

/** Updates an existing form's fields or settings. */
export async function updateForm(
  id: number,
  input: z.infer<typeof UpdateFormSchema>
): Promise<ActionResult<Form>> {
  return run(async () => {
    const formId = FormIdSchema.parse({ id }).id;
    const data = UpdateFormSchema.parse(input);
    const existing = await loadForm(formId);
    const { user, website } = await requireWebsiteAccess(existing.websiteId, 'forms', 'EDIT');
    if (data.redirectPageId) {
      const page = await db.page.findFirst({ where: { id: data.redirectPageId, websiteId: existing.websiteId }, select: { id: true } });
      if (!page) throw new ActionError('Redirect page does not belong to this website.');
    }
    const updated = await db.form.update({
      where: { id: formId },
      data: {
        ...(data.name ? { name: data.name } : {}),
        ...(data.fields
          ? { fields: normalizeFormFields(data.fields, existing.fields as Array<Record<string, unknown>>) as Prisma.InputJsonValue }
          : {}),
        ...(data.notifyEmails ? { notifyEmails: data.notifyEmails as Prisma.InputJsonValue } : {}),
        ...(data.successMessage ? { successMessage: data.successMessage as Prisma.InputJsonValue } : {}),
        ...(data.captchaEnabled !== undefined ? { captchaEnabled: data.captchaEnabled } : {}),
        ...(data.redirectPageId !== undefined ? { redirectPageId: data.redirectPageId } : {}),
      },
    });
    await logAudit({
      tenantId: website.tenantId, userId: user.id, action: 'UPDATE_FORM', entityType: 'Form', entityId: formId,
      before: { name: existing.name }, after: { name: updated.name },
    });
    return updated;
  });
}

/** Permanently deletes a form and all its submissions. */
export async function deleteForm(id: number): Promise<ActionResult<null>> {
  return run(async () => {
    const formId = FormIdSchema.parse({ id }).id;
    const existing = await loadForm(formId);
    const { user, website } = await requireWebsiteAccess(existing.websiteId, 'forms', 'EDIT');
    await db.$transaction([
      db.formSubmission.deleteMany({ where: { formId } }),
      db.form.delete({ where: { id: formId } }),
    ]);
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'DELETE_FORM', entityType: 'Form', entityId: formId, before: { name: existing.name } });
    return null;
  });
}

/** Lists all forms for a website. */
export async function listForms(websiteId: number): Promise<ActionResult<Form[]>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ websiteId }).websiteId;
    await requireWebsiteAccess(wsId, 'forms', 'VIEW');
    const forms = await db.form.findMany({
      where: { websiteId: wsId },
      orderBy: { createdAt: 'asc' },
      include: { _count: { select: { submissions: true } } },
    });
    return forms as unknown as Form[];
  });
}

/** Returns a single form (the builder's data source). */
export async function getForm(id: number): Promise<ActionResult<Form>> {
  return run(async () => {
    const form = await loadForm(id);
    await requireWebsiteAccess(form.websiteId, 'forms', 'VIEW');
    return form;
  });
}

/** Returns paginated submissions for a form, optionally filtered by read status (F11.4). */
export async function getFormSubmissions(
  formId: number,
  filters: z.input<typeof GetSubmissionsFiltersSchema> = {}
): Promise<ActionResult<FormSubmission[]>> {
  return run(async () => {
    const parsedFormId = z.coerce.number().int().positive().safe().parse(formId);
    const f = GetSubmissionsFiltersSchema.parse(filters ?? {});
    const form = await loadForm(parsedFormId);
    await requireWebsiteAccess(form.websiteId, 'forms', 'VIEW');
    return db.formSubmission.findMany({
      where: { formId: parsedFormId, ...(f.isRead !== undefined ? { isRead: f.isRead } : {}) },
      orderBy: { submittedAt: 'desc' },
      skip: (f.page - 1) * f.pageSize,
      take: f.pageSize,
    });
  });
}

/** Marks a form submission as read. */
export async function markSubmissionRead(id: number): Promise<ActionResult<null>> {
  return run(async () => {
    const submissionId = z.coerce.number().int().positive().safe().parse(id);
    const submission = await db.formSubmission.findUnique({ where: { id: submissionId }, include: { form: true } });
    if (!submission) throw new ActionError('Submission not found.');
    const { user, website } = await requireWebsiteAccess(submission.form.websiteId, 'forms', 'VIEW');
    await db.formSubmission.update({ where: { id: submissionId }, data: { isRead: true } });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'MARK_SUBMISSION_READ', entityType: 'FormSubmission', entityId: submissionId });
    return null;
  });
}

/** Exports all submissions for a form as a CSV string (F11.4). */
export async function exportSubmissions(formId: number): Promise<ActionResult<string>> {
  return run(async () => {
    const parsedFormId = z.coerce.number().int().positive().safe().parse(formId);
    const form = await loadForm(parsedFormId);
    const { user, website } = await requireWebsiteAccess(form.websiteId, 'forms', 'VIEW');
    const submissions = await db.formSubmission.findMany({ where: { formId: parsedFormId }, orderBy: { submittedAt: 'asc' } });
    const fields = (form.fields as Array<{ id: string }>) ?? [];
    const header = ['submittedAt', 'language', 'pageId', 'spamScore', 'isRead', ...fields.map((f) => f.id)];
    const rows = submissions.map((s) => {
      const values = (s.values ?? {}) as Record<string, unknown>;
      return [
        s.submittedAt.toISOString(),
        s.language,
        s.pageId ? String(s.pageId) : '',
        String(s.spamScore),
        String(s.isRead),
        ...fields.map((f) => csvCell(values[f.id])),
      ].join(',');
    });
    const csv = [header.join(','), ...rows].join('\n');
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'EXPORT_SUBMISSIONS', entityType: 'Form', entityId: parsedFormId, after: { count: submissions.length } });
    return csv;
  });
}
