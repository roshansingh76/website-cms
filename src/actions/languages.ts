'use server';

import { db } from '@/lib/prisma';
import { z } from 'zod';
import { logAudit } from '@/lib/audit';
import { run, requireWebsiteAccess, ActionError } from '@/lib/guards';
import { websiteLanguages, tr } from '@/lib/i18n';
import type { ActionResult } from '@/types';

// ── Schemas ───────────────────────────────────────────────────────────────────

const WebsiteIdSchema = z.object({ websiteId: z.coerce.number().int().positive().safe() });

const LanguageActionSchema = z.object({
  websiteId: z.coerce.number().int().positive().safe(),
  code: z.string().trim().toLowerCase().min(2).max(10),
});

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Languages are owner-only (PRD permissions table: Client Yes, Sub User No). */
async function requireLanguageOwner(websiteId: number) {
  const { user, website } = await requireWebsiteAccess(websiteId, null, 'VIEW');
  if (user.role !== 'CLIENT') throw new ActionError('Only the account owner can manage website languages.');
  return { user, website };
}

// ── Actions ───────────────────────────────────────────────────────────────────

/** Adds a language to a website's supported language list (F13.1). */
export async function addLanguage(
  websiteId: number,
  code: string
): Promise<ActionResult<null>> {
  return run(async () => {
    const parsed = LanguageActionSchema.parse({ websiteId, code });
    const { user, website } = await requireLanguageOwner(parsed.websiteId);
    const languages = websiteLanguages(website.languages, website.defaultLanguage);
    if (languages.includes(parsed.code)) throw new ActionError('That language is already on this website.');
    await db.website.update({
      where: { id: parsed.websiteId },
      data: { languages: [...languages, parsed.code] },
    });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'ADD_LANGUAGE', entityType: 'Website', entityId: parsed.websiteId, after: { code: parsed.code, languages: [...languages, parsed.code] } });
    return null;
  });
}

/** Removes a language from a website (cannot remove the default language — F13.1). */
export async function removeLanguage(
  websiteId: number,
  code: string
): Promise<ActionResult<null>> {
  return run(async () => {
    const parsed = LanguageActionSchema.parse({ websiteId, code });
    const { user, website } = await requireLanguageOwner(parsed.websiteId);
    if (parsed.code === website.defaultLanguage) throw new ActionError('You cannot remove the default language. Choose a different default first.');
    const remaining = websiteLanguages(website.languages, website.defaultLanguage).filter((l) => l !== parsed.code);
    await db.website.update({ where: { id: parsed.websiteId }, data: { languages: remaining } });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'REMOVE_LANGUAGE', entityType: 'Website', entityId: parsed.websiteId, before: { code: parsed.code }, after: { languages: remaining } });
    return null;
  });
}

/** Changes the default language for a website (F13.1). */
export async function setDefaultLanguage(
  websiteId: number,
  code: string
): Promise<ActionResult<null>> {
  return run(async () => {
    const parsed = LanguageActionSchema.parse({ websiteId, code });
    const { user, website } = await requireLanguageOwner(parsed.websiteId);
    if (!websiteLanguages(website.languages, website.defaultLanguage).includes(parsed.code)) {
      throw new ActionError('That language is not on this website.');
    }
    await db.website.update({ where: { id: parsed.websiteId }, data: { defaultLanguage: parsed.code } });
    await logAudit({ tenantId: website.tenantId, userId: user.id, action: 'SET_DEFAULT_LANGUAGE', entityType: 'Website', entityId: parsed.websiteId, before: { defaultLanguage: website.defaultLanguage }, after: { defaultLanguage: parsed.code } });
    return null;
  });
}

/** Returns the language configuration (default + supported list) for a website. */
export async function getLanguages(
  websiteId: number
): Promise<ActionResult<{ defaultLanguage: string; languages: string[] }>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ websiteId }).websiteId;
    const { website } = await requireWebsiteAccess(wsId, null, 'VIEW');
    return {
      defaultLanguage: website.defaultLanguage,
      languages: websiteLanguages(website.languages, website.defaultLanguage),
    };
  });
}

/**
 * Translation coverage report (F13.2): what is still missing, per language,
 * across pages, posts and menu items. Section titles are checked per field in
 * the editor; this gives the languages screen its headline list.
 */
export async function getMissingTranslations(
  websiteId: number
): Promise<ActionResult<Array<{ entityType: string; entityId: number; label: string; missing: string[] }>>> {
  return run(async () => {
    const wsId = WebsiteIdSchema.parse({ websiteId }).websiteId;
    const { website } = await requireWebsiteAccess(wsId, null, 'VIEW');
    const languages = websiteLanguages(website.languages, website.defaultLanguage);
    const missingFor = (value: unknown) =>
      languages.filter((l) => {
        const v = (value ?? {}) as Record<string, unknown>;
        return typeof v[l] !== 'string' || (v[l] as string).trim() === '';
      });
    const [pages, posts, menuItems] = await Promise.all([
      db.page.findMany({ where: { websiteId: wsId }, select: { id: true, title: true } }),
      db.post.findMany({ where: { websiteId: wsId }, select: { id: true, title: true } }),
      db.menuItem.findMany({ where: { menu: { websiteId: wsId } }, select: { id: true, label: true } }),
    ]);
    const out: Array<{ entityType: string; entityId: number; label: string; missing: string[] }> = [];
    for (const p of pages) {
      const missing = missingFor(p.title);
      if (missing.length) out.push({ entityType: 'Page', entityId: p.id, label: tr(p.title, website.defaultLanguage, website.defaultLanguage), missing });
    }
    for (const p of posts) {
      const missing = missingFor(p.title);
      if (missing.length) out.push({ entityType: 'Post', entityId: p.id, label: tr(p.title, website.defaultLanguage, website.defaultLanguage), missing });
    }
    for (const i of menuItems) {
      const missing = missingFor(i.label);
      if (missing.length) out.push({ entityType: 'MenuItem', entityId: i.id, label: tr(i.label, website.defaultLanguage, website.defaultLanguage), missing });
    }
    return out;
  });
}
