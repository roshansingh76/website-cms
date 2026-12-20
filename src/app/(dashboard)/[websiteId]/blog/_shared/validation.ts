import { z } from 'zod';
import { ActionError } from '@/lib/guards';
import { websiteLanguages } from '@/lib/i18n';
import { db } from '@/lib/prisma';
import type { Website } from '@/generated/prisma';

/** Raw translatable input: `{ [lang]: string }`. Cleaned with `cleanTr` against the site's languages. */
export const trInput = (max = 500) => z.record(z.string(), z.string().max(max, `must be at most ${max} characters`));

export const idInput = z.string().min(1).max(64);

export function siteLangs(website: Website): { languages: string[]; defaultLanguage: string } {
  return { languages: websiteLanguages(website.languages, website.defaultLanguage), defaultLanguage: website.defaultLanguage };
}

/** Keeps only the website's languages, trims values and drops empty ones. */
export function cleanTr(value: Record<string, string> | undefined | null, languages: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const lang of languages) {
    const v = value?.[lang]?.trim();
    if (v) out[lang] = v;
  }
  return out;
}

/** Cleans a translatable value and requires the default language to be filled in. */
export function requiredTr(
  value: Record<string, string> | undefined | null,
  website: Website,
  label: string,
): Record<string, string> {
  const { languages, defaultLanguage } = siteLangs(website);
  const out = cleanTr(value, languages);
  if (!out[defaultLanguage]) throw new ActionError(`${label} is required in the default language (${defaultLanguage}).`);
  return out;
}

/** Ensures a media asset belongs to the website. */
export async function assertMedia(websiteId: number, id: number | null | undefined, label = 'Image'): Promise<string | null> {
  if (!id) return null;
  const asset = await db.mediaAsset.findFirst({ where: { id, websiteId }, select: { id: true } });
  if (!asset) throw new ActionError(`${label} was not found in this website's media library.`);
  return String(asset.id);
}

/** Image assets of a website for pickers. */
export async function listImages(websiteId: number) {
  return db.mediaAsset.findMany({
    where: { websiteId, fileType: { in: ['IMAGE', 'SVG'] } },
    select: { id: true, fileUrl: true, altText: true },
    orderBy: { createdAt: 'desc' },
    take: 500,
  });
}

export type ImageOption = Awaited<ReturnType<typeof listImages>>[number];
