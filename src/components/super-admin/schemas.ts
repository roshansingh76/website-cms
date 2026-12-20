import { z } from 'zod';

/** Shared (client + server) validation for the Super Admin console. */

export const PLAN_FEATURES = [
  'blog',
  'multilanguage',
  'forms',
  'seo',
  'contact',
  'navigation',
  'scheduling',
  'api',
] as const;

export const TEMPLATE_STATUSES = ['draft', 'published', 'retired'] as const;
export type TemplateStatus = (typeof TEMPLATE_STATUSES)[number];

const slugKey = z
  .string()
  .min(1)
  .max(60)
  .regex(/^[a-z][a-z0-9_-]*$/, 'must be lowercase letters, digits, "-" or "_" and start with a letter');

const hexColor = z.string().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/, 'must be a hex color like #1E40AF');

export const DefaultThemeSchema = z
  .object({
    primaryColor: hexColor,
    secondaryColor: hexColor,
    accentColor: hexColor,
    headingFont: z.string().min(1),
    bodyFont: z.string().min(1),
    buttonStyle: z.string().min(1),
  })
  .strict();
export type DefaultTheme = z.infer<typeof DefaultThemeSchema>;

export const DEFAULT_THEME: DefaultTheme = {
  primaryColor: '#3B82F6',
  secondaryColor: '#1E40AF',
  accentColor: '#F59E0B',
  headingFont: 'Inter',
  bodyFont: 'Inter',
  buttonStyle: 'rounded',
};

const localized = z.object({ en: z.string().min(1) }).catchall(z.string());

export const SupportedSectionsSchema = z
  .object({
    sections: z.array(z.object({ key: slugKey, variants: z.array(z.string().min(1)).min(1) }).strict()),
    demoPages: z
      .array(
        z
          .object({
            title: localized,
            slug: localized,
            isHome: z.boolean().optional(),
            isNotFound: z.boolean().optional(),
            sections: z.array(
              z.object({ key: slugKey, variant: z.string().min(1), content: z.record(z.unknown()) }).strict(),
            ),
          })
          .strict(),
      )
      .optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    const variants = new Map<string, string[]>();
    val.sections.forEach((s, i) => {
      if (variants.has(s.key)) ctx.addIssue({ code: 'custom', path: ['sections', i, 'key'], message: `duplicate section "${s.key}"` });
      variants.set(s.key, s.variants);
    });
    const pages = val.demoPages ?? [];
    if (pages.filter((p) => p.isHome).length > 1) ctx.addIssue({ code: 'custom', path: ['demoPages'], message: 'only one demo page can be the home page' });
    pages.forEach((p, pi) =>
      p.sections.forEach((s, si) => {
        const v = variants.get(s.key);
        if (!v) {
          ctx.addIssue({ code: 'custom', path: ['demoPages', pi, 'sections', si, 'key'], message: `section "${s.key}" is not in the template's sections` });
        } else if (!v.includes(s.variant)) {
          ctx.addIssue({ code: 'custom', path: ['demoPages', pi, 'sections', si, 'variant'], message: `variant "${s.variant}" is not supported for "${s.key}"` });
        }
      }),
    );
  });
export type SupportedSections = z.infer<typeof SupportedSectionsSchema>;

/** Accepts legacy array data (e.g. ['hero','about']) and normalises it to the object shape. */
export function normalizeSupportedSections(raw: unknown): SupportedSections {
  if (Array.isArray(raw)) {
    return { sections: raw.filter((k): k is string => typeof k === 'string').map((key) => ({ key, variants: ['default'] })) };
  }
  if (raw && typeof raw === 'object' && Array.isArray((raw as { sections?: unknown }).sections)) {
    return raw as SupportedSections;
  }
  return { sections: [] };
}

export const ContentSchemaSchema = z
  .object({
    type: z.literal('object'),
    properties: z.record(z.object({ type: z.string().min(1) }).passthrough()),
    required: z.array(z.string()).optional(),
  })
  .passthrough();

export const SectionTypeInputSchema = z.object({
  key: slugKey,
  name: z.string().trim().min(1).max(100),
  contentSchema: ContentSchemaSchema,
  variants: z.array(z.string().trim().min(1)).min(1, 'at least one variant is required'),
});
export type SectionTypeInput = z.infer<typeof SectionTypeInputSchema>;

/** Formats zod issues for display next to a JSON editor. */
export function formatIssues(error: z.ZodError): string[] {
  return error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
}

/** Parses JSON text and validates it with a schema. */
export function parseJsonWith<T>(text: string, schema: z.ZodType<T>): { ok: true; value: T } | { ok: false; errors: string[] } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return { ok: false, errors: [`Invalid JSON: ${(e as Error).message}`] };
  }
  const r = schema.safeParse(raw);
  return r.success ? { ok: true, value: r.data } : { ok: false, errors: formatIssues(r.error) };
}
