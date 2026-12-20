export type Translatable = Record<string, string>;

/** Reads one language from a translatable value, falling back to the default language (F13.3). */
export function tr(value: unknown, lang: string, fallback: string): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && !Array.isArray(value)) {
    const v = value as Record<string, unknown>;
    const hit = v[lang];
    if (typeof hit === 'string' && hit !== '') return hit;
    const fb = v[fallback];
    if (typeof fb === 'string') return fb;
    const first = Object.values(v).find((x) => typeof x === 'string');
    return (first as string) ?? '';
  }
  return String(value);
}

/** True if `value` looks like { en: "...", hi: "..." } keyed only by the site's language codes. */
export function isTranslatable(value: unknown, languages: string[]): value is Translatable {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  return keys.length > 0 && keys.every((k) => languages.includes(k) && typeof (value as Record<string, unknown>)[k] === 'string');
}

/** Recursively resolves every translatable leaf in a JSON tree into a single language. */
export function resolveDeep(value: unknown, lang: string, fallback: string, languages: string[]): unknown {
  if (isTranslatable(value, languages)) return tr(value, lang, fallback);
  if (Array.isArray(value)) return value.map((v) => resolveDeep(v, lang, fallback, languages));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, resolveDeep(v, lang, fallback, languages)]),
    );
  }
  return value;
}

/** Lists languages for which a translatable value is missing or empty (F13.2). */
export function missingLanguages(value: unknown, languages: string[]): string[] {
  const v = (value ?? {}) as Record<string, unknown>;
  return languages.filter((l) => typeof v[l] !== 'string' || (v[l] as string).trim() === '');
}

export function websiteLanguages(languages: unknown, defaultLanguage: string): string[] {
  const list = Array.isArray(languages) ? (languages as string[]) : [];
  return list.includes(defaultLanguage) ? list : [defaultLanguage, ...list];
}

// ── v5.0: language switcher helpers ────────────────────────────────────────────

/** Languages written right-to-left; previews/renderers set dir="rtl" for these. */
export const RTL_LANGUAGES = ['ar', 'he', 'fa', 'ur', 'ps', 'sd', 'yi', 'dv'];

export function isRtlLanguage(lang: string): boolean {
  const base = String(lang || 'en').toLowerCase().split('-')[0];
  return RTL_LANGUAGES.includes(base);
}

/** Human label for a language code, e.g. en -> "English", hi -> "Hindi".
 *  Falls back to the upper-cased code where Intl has no name. Pure + safe
 *  everywhere (Node, browsers) — never throws. */
export function languageLabel(code: string): string {
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'language' }).of(code);
    if (name && name !== code) return name;
  } catch { /* fall through */ }
  return String(code || '').toUpperCase();
}
