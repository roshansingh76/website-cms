'use server';

import { db } from '@/lib/prisma';
import { z } from 'zod';
import { logAudit } from '@/lib/audit';
import { run, requireWebsiteAccess, ActionError } from '@/lib/guards';
import { HEX_COLOR, THEME_FONTS, BUTTON_STYLES, LAYOUT_WIDTHS, HEADER_LAYOUTS, FOOTER_LAYOUTS } from '@/lib/contrast';
import { validateCustomCss } from '@/lib/css-validate';
import type { ActionResult, Theme } from '@/types';

// ── Schemas ───────────────────────────────────────────────────────────────────

const WebsiteIdSchema = z.object({ websiteId: z.coerce.number().int().positive().safe() });

const UpdateThemeSchema = z.object({
  primaryColor: z.string().regex(HEX_COLOR).optional(),
  secondaryColor: z.string().regex(HEX_COLOR).optional(),
  accentColor: z.string().regex(HEX_COLOR).optional(),
  headingFont: z.enum(THEME_FONTS).optional(),
  bodyFont: z.enum(THEME_FONTS).optional(),
  buttonStyle: z.enum(BUTTON_STYLES).optional(),
  // v5.0 layout possibilities
  layoutWidth: z.enum(LAYOUT_WIDTHS).optional(),
  headerLayout: z.enum(HEADER_LAYOUTS).optional(),
  headerSticky: z.boolean().optional(),
  footerLayout: z.enum(FOOTER_LAYOUTS).optional(),
});

const UpdateCustomCssSchema = z.object({
  websiteId: z.coerce.number().int().positive().safe(),
  css: z.string().max(60_000),
});

const DEFAULT_THEME = {
  primaryColor: '#3B82F6',
  secondaryColor: '#1E40AF',
  accentColor: '#F59E0B',
  headingFont: 'Inter',
  bodyFont: 'Inter',
  buttonStyle: 'rounded',
  layoutWidth: 'boxed',
  headerLayout: 'logo-left',
  headerSticky: true,
  footerLayout: 'columns',
} as const;

/** Returns the website's theme, creating defaults from the template when missing. */
async function ensureTheme(websiteId: number, tenantId: number, userId: number) {
  const existing = await db.theme.findUnique({ where: { websiteId } });
  if (existing) return existing;
  const website = await db.website.findUnique({ where: { id: websiteId }, select: { templateId: true } });
  const template = website?.templateId
    ? await db.template.findUnique({ where: { id: website.templateId }, select: { defaultTheme: true } })
    : null;
  const defaults = { ...DEFAULT_THEME, ...((template?.defaultTheme as Record<string, unknown> | null) ?? {}) };
  return db.theme.create({
    data: {
      websiteId,
      tenantId,
      primaryColor: String(defaults.primaryColor ?? DEFAULT_THEME.primaryColor),
      secondaryColor: String(defaults.secondaryColor ?? DEFAULT_THEME.secondaryColor),
      accentColor: String(defaults.accentColor ?? DEFAULT_THEME.accentColor),
      headingFont: String(defaults.headingFont ?? DEFAULT_THEME.headingFont),
      bodyFont: String(defaults.bodyFont ?? DEFAULT_THEME.bodyFont),
      buttonStyle: String(defaults.buttonStyle ?? DEFAULT_THEME.buttonStyle),
      layoutWidth: String(defaults.layoutWidth ?? DEFAULT_THEME.layoutWidth),
      headerLayout: String(defaults.headerLayout ?? DEFAULT_THEME.headerLayout),
      headerSticky: typeof defaults.headerSticky === 'boolean' ? defaults.headerSticky : DEFAULT_THEME.headerSticky,
      footerLayout: String(defaults.footerLayout ?? DEFAULT_THEME.footerLayout),
      createdBy: userId,
    },
  });
}

// ── Actions ───────────────────────────────────────────────────────────────────

/** Returns the theme settings for a website (F6). */
export async function getTheme(websiteId: number): Promise<ActionResult<Theme>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ websiteId }).websiteId;
    const { user, website } = await requireWebsiteAccess(wsId, 'theme', 'VIEW');
    return ensureTheme(wsId, website.tenantId, user.id);
  });
}

/** Updates colours (hex), fonts (curated list) and button style (F6.1/F6.2). */
export async function updateTheme(
  websiteId: number,
  input: z.infer<typeof UpdateThemeSchema>
): Promise<ActionResult<Theme>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ websiteId }).websiteId;
    const data = UpdateThemeSchema.parse(input);
    const { user, website } = await requireWebsiteAccess(wsId, 'theme', 'EDIT');
    const before = await ensureTheme(wsId, website.tenantId, user.id);
    const updated = await db.theme.update({
      where: { websiteId: wsId },
      data: {
        ...(data.primaryColor ? { primaryColor: data.primaryColor } : {}),
        ...(data.secondaryColor ? { secondaryColor: data.secondaryColor } : {}),
        ...(data.accentColor ? { accentColor: data.accentColor } : {}),
        ...(data.headingFont ? { headingFont: data.headingFont } : {}),
        ...(data.bodyFont ? { bodyFont: data.bodyFont } : {}),
        ...(data.buttonStyle ? { buttonStyle: data.buttonStyle } : {}),
        ...(data.layoutWidth ? { layoutWidth: data.layoutWidth } : {}),
        ...(data.headerLayout ? { headerLayout: data.headerLayout } : {}),
        ...(data.headerSticky !== undefined ? { headerSticky: data.headerSticky } : {}),
        ...(data.footerLayout ? { footerLayout: data.footerLayout } : {}),
      },
    });
    await logAudit({
      tenantId: website.tenantId, userId: user.id, action: 'UPDATE_THEME', entityType: 'Theme', entityId: updated.id,
      before: { primaryColor: before.primaryColor, headingFont: before.headingFont, bodyFont: before.bodyFont, buttonStyle: before.buttonStyle, layoutWidth: before.layoutWidth, headerLayout: before.headerLayout, headerSticky: before.headerSticky, footerLayout: before.footerLayout },
      after: { primaryColor: updated.primaryColor, headingFont: updated.headingFont, bodyFont: updated.bodyFont, buttonStyle: updated.buttonStyle, layoutWidth: updated.layoutWidth, headerLayout: updated.headerLayout, headerSticky: updated.headerSticky, footerLayout: updated.footerLayout },
    });
    return updated;
  });
}

/** Replaces the custom CSS for a website's theme; invalid CSS is rejected (F6.5). */
export async function updateCustomCss(
  websiteId: number,
  css: string
): Promise<ActionResult<Theme>> {
  return run(async () => {
    const parsed = UpdateCustomCssSchema.parse({ websiteId, css });
    const { user, website } = await requireWebsiteAccess(parsed.websiteId, 'theme', 'EDIT');
    const problem = validateCustomCss(parsed.css);
    if (problem) throw new ActionError(`Invalid CSS: ${problem}`);
    await ensureTheme(parsed.websiteId, website.tenantId, user.id);
    const updated = await db.theme.update({
      where: { websiteId: parsed.websiteId },
      data: { customCss: parsed.css },
    });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'UPDATE_CUSTOM_CSS', entityType: 'Theme', entityId: updated.id, after: { bytes: parsed.css.length } });
    return updated;
  });
}
