import { apiHandler, preflight, presentLocation, presentMedia, presentMenu, presentPageSummary } from '@/lib/headless';
import { tr } from '@/lib/i18n';

export const dynamic = 'force-dynamic';
export const OPTIONS = preflight;

/** GET /api/v1/site?lang=xx — global site data: branding, theme, SEO defaults, menus, locations. */
export const GET = apiHandler(async (ctx) => {
  const { snapshot: s, lang } = ctx;
  const d = s.website.defaultLanguage;
  return {
    id: s.website.id,
    name: s.website.name,
    siteUrl: s.website.siteUrl,
    language: lang,
    defaultLanguage: d,
    languages: s.website.languages,
    timezone: s.website.timezone,
    version: ctx.versionNumber,
    preview: ctx.isPreview,
    branding: {
      logoLight: presentMedia(s, s.website.logoLightId, lang),
      logoDark: presentMedia(s, s.website.logoDarkId, lang),
      favicon: presentMedia(s, s.website.faviconId, lang),
    },
    // F6.4: ready-to-inject CSS variables plus the raw values.
    theme: s.theme && {
      ...s.theme,
      cssVariables: {
        '--color-primary': s.theme.primaryColor,
        '--color-secondary': s.theme.secondaryColor,
        '--color-accent': s.theme.accentColor,
        '--font-heading': s.theme.headingFont,
        '--font-body': s.theme.bodyFont,
        '--button-radius': s.theme.buttonStyle === 'pill' ? '9999px' : s.theme.buttonStyle === 'square' ? '0' : '0.5rem',
      },
    },
    template: s.website.template,
    seo: {
      siteTitle: tr(s.seo?.siteTitle, lang, d) || s.website.name,
      description: tr(s.seo?.defaultDescription, lang, d),
      shareImage: presentMedia(s, s.seo?.defaultShareImageId, lang),
      analyticsId: s.seo?.analyticsId ?? null,
      searchConsoleCode: s.seo?.searchConsoleCode ?? null,
    },
    menus: { header: presentMenu(ctx, s.menus.header), footer: presentMenu(ctx, s.menus.footer) },
    locations: s.locations.sort((a, b) => a.order - b.order).map((l) => presentLocation(ctx, l)),
    primaryLocation: (() => { const p = s.locations.find((l) => l.isPrimary); return p ? presentLocation(ctx, p) : null; })(),
    pages: s.pages.filter((p) => !p.isNotFound).map((p) => presentPageSummary(ctx, p)),
  };
});
