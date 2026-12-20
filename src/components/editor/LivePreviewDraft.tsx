'use client';

// ── REDESIGN: LivePreviewDraft — editor preview WITHOUT an iframe ────────────
// v3.5: (1) renders the real Header/Footer menu links (passed in from the
// editor page via getMenu) and footer social links, instead of the bare
// site name; (2) honours section VARIANTS (hero split/centered/minimal,
// about reverse, services list, gallery carousel, CTA banner, …) — the draft
// previously rendered one stacked layout for every variant, so a "split"
// hero looked wrong; (3) Blog Listing renders real post cards filtered by
// the selected category, matching /api/preview behaviour.
// v3.6: (1) header shows the uploaded website LOGO (logoUrl prop) instead of
// text-only branding, with graceful fallback to the site name if no logo is
// set or the file is missing; (2) hero images are CONTAINED and cropped
// (centered: max-width 720, 16:9; split: 4:3 column) instead of rendering at
// natural size full-width, which looked like a giant stock photo.
// v3.8 (from user screenshots): uniform cropped card/team/gallery images
// (was natural-size, ragged rows + clipped card titles), testimonial quotes
// no longer double up (seed text already contains quotes), grids use
// minmax(min(px,100%),1fr) so nothing overflows horizontally on narrow
// device previews, and the header logo is slightly larger.
// v4.2: (1) the MINIMAL hero now renders its hero/background image below the
// buttons (the branch previously ignored c.image entirely, so the photo
// never showed); (2) hero content may carry align: 'left'|'center'|'right'
// which shifts heading/subheading/buttons (unset = variant default: split
// left, centered/minimal center). Set from the editor's Hero alignment
// control; stored in section content JSON, backwards-compatible.
// v5.0 (complete layout update): container possibilities everywhere
// (Theme.layoutWidth boxed|wide|full, per-section content.width override);
// header — menu left/right/center (content.menuPosition / Theme.headerLayout),
// sticky header, mobile hamburger menu, LANGUAGE SWITCHER (schema existed
// since v1 but was never rendered), RTL dir; hero — image LEFT / image RIGHT
// / BACKGROUND full-bleed (variants image-left|image-right|background or
// content.mediaSide), full-bleed split edges; contact — renders the real
// selected FORM fields with validation + success state (was locations-only);
// blog — Read more / POST menu links open a real post detail view in the
// draft preview; embed — video URLs normalized (watch->embed) so iframes
// actually load instead of a broken grey box; footer — columns/simple with
// menu, normalized socials (Twitter/X handles work) and copyright line;
// images hide on error instead of broken-icon boxes; headings fall back to
// dark text when the secondary colour is too light to read on white.
import React, { memo, useEffect, useRef, useState } from 'react';
import { Eye, ExternalLink, Menu as MenuIcon, X as XIcon } from 'lucide-react';
import { resolveDeep, tr, isRtlLanguage, languageLabel } from '@/lib/i18n';
import { containerStyle, normalizeEmbedUrl, socialHref, socialNetwork, shareUrls, resolveSectionBackground, readingMinutes, normalizeMenuUrl, isExternalHref, SECTION_ANCHOR_IDS, sectionPaddingY, sectionIcon, starRating } from '@/lib/layout';
import { contrastRatio, readableTextOn } from '@/lib/contrast';

export interface DraftSectionItem {
  id: number;
  type: string;
  variant?: string;
  content: Record<string, unknown>;
}

export interface DraftPreviewTheme {
  primaryColor?: string;
  secondaryColor?: string;
  accentColor?: string;
  buttonStyle?: string;
  headingFont?: string;
  bodyFont?: string;
  // v5.0 layout possibilities (Theme columns; absent on older themes).
  layoutWidth?: string;
  headerLayout?: string;
  headerSticky?: boolean;
  footerLayout?: string;
}

export interface DraftMenuItem {
  id?: number;
  label: unknown;
  url?: string | null;
  linkType?: string | null;
  targetId?: number | null;
  parentItemId?: number | null;
  order?: number | null;
  openInNewTab?: boolean | null;
}

export interface DraftPost {
  id: number;
  title: unknown;
  excerpt?: unknown;
  body?: unknown;
  slug?: unknown;
  featuredImageId?: number | null;
  publishedAt?: string | null;
  status?: string | null;
  categoryIds?: number[];
  author?: { name?: string } | null;
}

/** v5.0: a real Form (Forms module) rendered by Contact sections. */
export interface DraftFormField {
  id: string;
  label: unknown;
  type: string;
  required?: boolean;
  placeholder?: unknown;
  options?: Array<{ value: string; label: unknown }>;
}

export interface DraftForm {
  id: number;
  name: string;
  fields?: DraftFormField[];
  successMessage?: unknown;
}

export interface DraftLocation {
  id: number;
  name: unknown;
  address: unknown;
  isPrimary?: boolean | null;
}

export interface LivePreviewDraftProps {
  items: DraftSectionItem[];
  language: string;
  languages?: string[];
  websiteName?: string;
  /** Uploaded website logo URL (light logo preferred). Falls back to the
   *  site-name text when null or when the file fails to load. */
  logoUrl?: string | null;
  theme?: DraftPreviewTheme | null;
  mediaById?: Record<string, string>;
  selectedId?: number;
  onSelect?: (id: number) => void;
  /** Real menu items (Navigation module) rendered inside Header/Footer sections. */
  menus?: { header?: DraftMenuItem[]; footer?: DraftMenuItem[] };
  /** Pages used to resolve PAGE menu targets to paths. */
  pages?: Array<{ id: number; slug: unknown; isHome?: boolean }>;
  /** Real posts rendered by Blog Listing sections. */
  posts?: DraftPost[];
  /** Contact locations rendered by Contact sections / footer primary location. */
  locations?: DraftLocation[];
  /** v5.0: real forms rendered by Contact sections (content.formId picks one). */
  forms?: DraftForm[];
  /** v5.0: called by the header language switcher (editor switches language). */
  onLanguageChange?: (lang: string) => void;
  /** v6.1: switch the previewed page (PAGE/SECTION menu links, slug buttons). */
  onNavigatePage?: (pageId: number) => void;
  /** v6.1: every section on the site with its page (SECTION targets + alias jumps). */
  sectionIndex?: Array<{ id: number; pageId: number; sectionTypeKey: string }>;
  /** v5.0: base URL for blog share links (defaults to the current page). */
  shareBaseUrl?: string;
}

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (v && typeof v === 'object' ? (v as Rec) : {});
const arr = (v: unknown): Rec[] => (Array.isArray(v) ? (v as Rec[]) : []);
const str = (v: unknown): string => (v == null ? '' : String(v));

/** Same allow-list approach as the preview route's richText(). */
function sanitizeRich(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son\w+="[^"]*"/gi, '')
    .replace(/\son\w+='[^']*'/gi, '')
    .replace(/javascript:/gi, '');
}

type CountdownUnitsProps = {
  targetMs: number;
  primary: string;
  headingFont: string;
  color: string;
};

// v7.1: the 1s countdown tick lives in this tiny component, so ticking
// re-renders ONLY the countdown digits instead of the entire preview tree
// (and the interval no longer resets on every editor keystroke).
function CountdownUnits({ targetMs, primary, headingFont, color }: CountdownUnitsProps) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const diff = Number.isFinite(targetMs) ? Math.max(0, targetMs - now) : 0;
  const units = [
    { v: Math.floor(diff / 864e5), l: 'Days' },
    { v: Math.floor(diff / 36e5) % 24, l: 'Hours' },
    { v: Math.floor(diff / 6e4) % 60, l: 'Minutes' },
    { v: Math.floor(diff / 1e3) % 60, l: 'Seconds' },
  ];
  return (
    <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap', margin: '22px 0' }}>
      {units.map((u) => (
        <div key={u.l} style={{ minWidth: 74 }}>
          <div style={{ fontFamily: headingFont, fontSize: 36, fontWeight: 800, background: primary, color: '#fff', borderRadius: 12, padding: '12px 8px' }}>{String(u.v).padStart(2, '0')}</div>
          <div style={{ fontSize: 12, marginTop: 6, color }}>{u.l}</div>
        </div>
      ))}
    </div>
  );
}

function LivePreviewDraftInner({
  items, language, languages, websiteName = 'Website', logoUrl, theme, mediaById = {}, selectedId, onSelect,
  menus, pages, posts, locations, forms, onLanguageChange, shareBaseUrl, onNavigatePage, sectionIndex,
}: LivePreviewDraftProps) {
  const [logoFailed, setLogoFailed] = useState(false);
  // v5.0 preview-only UI state: mobile nav, blog post detail, sent forms.
  const [navOpen, setNavOpen] = useState(false);
  const [openPostSlug, setOpenPostSlug] = useState<string | null>(null);
  const [sentFormIds, setSentFormIds] = useState<Record<number, boolean>>({});
  const [pendingSectionId, setPendingSectionId] = useState<number | null>(null);
  const [pendingCatId, setPendingCatId] = useState<string | null>(null);
  const [catOverride, setCatOverride] = useState<{ catId: string; sig: string } | null>(null);
  const [openDropIdx, setOpenDropIdx] = useState<number | null>(null);
  const [billYearly, setBillYearly] = useState(false);
  const [newsSent, setNewsSent] = useState<Record<number, boolean>>({});
  // v7.1: countdown ticking moved into CountdownUnits (per-block 1s tick).
  const scrollRef = useRef<HTMLDivElement | null>(null);
  // v5.0: blog post detail / language switches start at the top of the preview.
  useEffect(() => { scrollRef.current?.scrollTo({ top: 0 }); }, [openPostSlug, language]);
  // v6.1: after a cross-page SECTION/CATEGORY jump, scroll/filter once the
  // target page's sections have loaded into the preview.
  useEffect(() => {
    if (pendingSectionId == null) return;
    if (items.some((s) => s.id === pendingSectionId)) {
      document.getElementById(`section-${pendingSectionId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setPendingSectionId(null);
    }
  }, [items, pendingSectionId]);
  useEffect(() => {
    if (!pendingCatId) return;
    const blog = items.find((s) => s.type === 'blog-listing');
    if (blog) {
      setCatOverride({ catId: pendingCatId, sig: String(items[0]?.id ?? '') });
      setPendingCatId(null);
      document.getElementById(`section-${blog.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [items, pendingCatId]);
  const primary = theme?.primaryColor || '#2563eb';
  const secondary = theme?.secondaryColor || '#1e40af';
  // v5.0: a very light secondary (e.g. sage #b7c0b2) is unreadable as heading
  // text on white — headings fall back to slate-900 below a contrast floor.
  const headingColor = contrastRatio(secondary, '#ffffff') >= 2.5 ? secondary : '#0f172a';
  const accent = theme?.accentColor || '#f59e0b';
  const radius = theme?.buttonStyle === 'pill' ? '9999px' : theme?.buttonStyle === 'square' ? '0px' : '0.5rem';
  const headingFont = theme?.headingFont || 'Inter';
  const bodyFont = theme?.bodyFont || 'Inter';
  const langs = languages && languages.length ? languages : [language];
  const fallback = langs[0] || 'en';
  // v6.1: first section of each type gets a stable anchor id (#contact…)
  // so typed/seed hrefs like "#contact" jump to the right section.
  const aliasBySectionId: Record<number, string> = {};
  { const seen = new Set<string>(); for (const s of items) { const a = SECTION_ANCHOR_IDS[s.type]; if (a && !seen.has(a)) { aliasBySectionId[s.id] = a; seen.add(a); } } }

  const mediaUrl = (ref: unknown): string => {
    if (typeof ref !== 'string' || !ref) return '';
    if (/^https?:\/\//.test(ref) || ref.startsWith('/')) return ref;
    return mediaById[ref] ?? '';
  };

  const btnStyle = (secondaryBtn = false): React.CSSProperties =>
    secondaryBtn
      ? { display: 'inline-block', border: `2px solid ${primary}`, color: primary, padding: '9px 18px', borderRadius: radius, fontWeight: 600, textDecoration: 'none' }
      : { display: 'inline-block', background: primary, color: '#fff', padding: '10px 20px', borderRadius: radius, fontWeight: 600, textDecoration: 'none' };

  function renderButton(b: unknown, secondaryBtn = false) {
    const btn = rec(b);
    if (!btn.label) return null;
    // v6.1: buttons resolve like menu links (page switch/post open/anchor/
    // external new tab) instead of preventDefault-dead "#" clicks.
    const link = resolveLink(str(btn.href));
    return (
      <a href={link.href || '#'} target={link.external ? '_blank' : undefined} rel={link.external ? 'noreferrer' : undefined} onClick={(e) => { if (link.onClick) link.onClick(e); }} style={btnStyle(secondaryBtn)}>
        {str(btn.label)}
      </a>
    );
  }

  // v6.1 proper link handling: PAGE links switch the previewed page,
  // SECTION links scroll (switching page first when needed), CATEGORY
  // links filter the blog listing, POST links open the post view, and
  // URL/external links open in a new tab — nothing is a dead "#" anymore.
  const pageSet = pages ?? [];
  const scrollToSectionId = (id: number) => {
    document.getElementById(`section-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  type ResolvedLink = { href: string; external: boolean; onClick?: (e: React.MouseEvent) => void };
  function findPostBySlug(slug: string): DraftPost | undefined {
    return (posts ?? []).find((p) => tr(p.slug, language, fallback) === slug || tr(p.slug, fallback, fallback) === slug);
  }
  function categoryLink(catId: string): ResolvedLink {
    const blogHere = items.find((s) => s.type === 'blog-listing');
    if (blogHere) {
      return { href: '#', external: false, onClick: (e) => { e.preventDefault(); setCatOverride({ catId, sig: String(items[0]?.id ?? '') }); scrollToSectionId(blogHere.id); } };
    }
    const home = pageSet.find((p) => p.isHome) ?? pageSet[0];
    if (home && onNavigatePage) {
      return { href: '#', external: false, onClick: (e) => { e.preventDefault(); setPendingCatId(catId); onNavigatePage(home.id); } };
    }
    return { href: '#', external: false };
  }
  function resolveLink(rawHref: string): ResolvedLink {
    const href = String(rawHref ?? '').trim();
    if (!href || href === '#') return { href: '#', external: false };
    if (/^(mailto:|tel:)/i.test(href)) return { href, external: false };
    if (href.startsWith('#')) return { href, external: false };
    if (isExternalHref(href)) return { href, external: true };
    const path = href.replace(/^\/+/, '').replace(/\/+$/, '');
    const seg = path.split('/');
    if (!path) {
      const home = pageSet.find((p) => p.isHome) ?? pageSet[0];
      return { href: '/', external: false, onClick: home && onNavigatePage ? (e) => { e.preventDefault(); onNavigatePage(home.id); } : undefined };
    }
    if (seg[0] === 'blog' && seg[1] && seg[1] !== 'category') {
      const post = findPostBySlug(decodeURIComponent(seg[1]));
      if (post) return { href, external: false, onClick: (e) => { e.preventDefault(); setOpenPostSlug(tr(post.slug, language, fallback)); } };
    }
    const catSlug = seg[0] === 'blog' && seg[1] === 'category' ? seg[2] : seg[0] === 'category' ? seg[1] : null;
    if (catSlug && /^\d+$/.test(decodeURIComponent(catSlug))) return categoryLink(decodeURIComponent(catSlug));
    if (seg[0] === 'blog' && !seg[1]) {
      const blogHere = items.find((s) => s.type === 'blog-listing');
      if (blogHere) return { href, external: false, onClick: (e) => { e.preventDefault(); scrollToSectionId(blogHere.id); } };
      const home = pageSet.find((p) => p.isHome) ?? pageSet[0];
      if (home && onNavigatePage) return { href, external: false, onClick: (e) => { e.preventDefault(); onNavigatePage(home.id); } };
      return { href, external: false };
    }
    const page = pageSet.find((p) => { const sl = tr(p.slug, language, fallback); return sl && sl.replace(/^\/+|\/+$/g, '') === path; })
      ?? pageSet.find((p) => { const sl = tr(p.slug, fallback, fallback); return sl && sl.replace(/^\/+|\/+$/g, '') === path; });
    if (page) {
      return { href: page.isHome ? '/' : `/${path}`, external: false, onClick: onNavigatePage ? (e) => { e.preventDefault(); onNavigatePage(page.id); } : undefined };
    }
    const aliasType = Object.entries(SECTION_ANCHOR_IDS).find(([, a]) => a === seg[0])?.[0];
    if (aliasType) {
      const here = items.find((s) => s.type === aliasType);
      if (here) return { href: `#${seg[0]}`, external: false, onClick: (e) => { e.preventDefault(); scrollToSectionId(here.id); } };
      const target = (sectionIndex ?? []).find((s) => s.sectionTypeKey === aliasType);
      if (target && onNavigatePage) {
        return { href: `#section-${target.id}`, external: false, onClick: (e) => { e.preventDefault(); setPendingSectionId(target.id); onNavigatePage(target.pageId); } };
      }
    }
    const normalized = normalizeMenuUrl(href);
    return { href: normalized ?? '#', external: normalized ? isExternalHref(normalized) : false };
  }
  function resolveMenuItem(item: DraftMenuItem): ResolvedLink {
    if (item.linkType === 'PAGE' && item.targetId != null) {
      const page = pageSet.find((p) => p.id === item.targetId);
      if (!page) return { href: '#', external: false };
      return {
        href: page.isHome ? '/' : '#', external: false,
        onClick: onNavigatePage ? (e) => { e.preventDefault(); onNavigatePage(page.id); } : (e) => e.preventDefault(),
      };
    }
    if (item.linkType === 'POST' && item.targetId != null) {
      const post = (posts ?? []).find((p) => p.id === item.targetId);
      if (!post) return { href: '#', external: false };
      return { href: '#', external: false, onClick: (e) => { e.preventDefault(); setOpenPostSlug(tr(post.slug, language, fallback)); } };
    }
    if (item.linkType === 'SECTION' && item.targetId != null) {
      const targetId = item.targetId;
      const here = items.some((s) => s.id === targetId);
      const pageId = (sectionIndex ?? []).find((s) => s.id === targetId)?.pageId;
      return {
        href: `#section-${targetId}`, external: false,
        onClick: (e) => {
          e.preventDefault();
          if (here) scrollToSectionId(targetId);
          else if (pageId != null && onNavigatePage) { setPendingSectionId(targetId); onNavigatePage(pageId); }
        },
      };
    }
    if (item.linkType === 'CATEGORY' && item.targetId != null) return categoryLink(String(item.targetId));
    if (item.url) return resolveLink(item.url);
    return { href: '#', external: false };
  }

  function renderMenuLinks(list: DraftMenuItem[] | undefined, style: React.CSSProperties, mode: 'header' | 'footer' | 'mobile' = 'header') {
    const all = list ?? [];
    const topLevel = all
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => item.parentItemId == null)
      .sort((a, b) => (a.item.order ?? a.index) - (b.item.order ?? b.index))
      .map(({ item }) => item);
    if (topLevel.length === 0) return null;
    // v6.1: dropdown children actually render now (were dropped silently):
    // hover dropdown on desktop, indented stacked list on mobile/footer.
    const descendantsOf = (parentId: number | null | undefined): DraftMenuItem[] =>
      all.filter((c) => c.parentItemId != null && c.parentItemId === parentId)
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        .flatMap((k) => [k, ...descendantsOf(k.id)]);
    const linkTag = (item: DraftMenuItem, key: React.Key) => {
      const r = resolveMenuItem(item);
      const external = r.external || Boolean(item.openInNewTab);
      return (
        <a
          key={key}
          href={r.href}
          target={external ? '_blank' : undefined}
          rel={external ? 'noreferrer' : undefined}
          onClick={(e) => { setNavOpen(false); setOpenDropIdx(null); if (r.onClick) r.onClick(e); }}
          style={style}
        >
          {tr(item.label, language, fallback)}
        </a>
      );
    };
    return (
      <>
        {topLevel.map((item, i) => {
          const kids = descendantsOf(item.id);
          if (!kids.length) return linkTag(item, i);
          if (mode !== 'header') {
            return (
              <span key={i}>
                {linkTag(item, `${i}-p`)}
                {kids.map((k) => (
                  <span key={k.id} style={{ display: 'block', marginLeft: 14 }}>{linkTag(k, `k-${k.id}`)}</span>
                ))}
              </span>
            );
          }
          return (
            <span key={i} style={{ position: 'relative', display: 'inline-block' }}
              onMouseEnter={() => setOpenDropIdx(i)} onMouseLeave={() => setOpenDropIdx(null)}>
              {linkTag(item, `${i}-p`)}
              {openDropIdx === i ? (
                <span style={{ position: 'absolute', top: '100%', left: 0, display: 'flex', flexDirection: 'column', gap: 2, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 8, minWidth: 190, zIndex: 60, boxShadow: '0 12px 32px rgba(15,23,42,0.16)' }}>
                  {kids.map((k) => <span key={k.id} style={{ display: 'block', padding: '4px 6px' }}>{linkTag(k, `k-${k.id}`)}</span>)}
                </span>
              ) : null}
            </span>
          );
        })}
      </>
    );
  }

  function renderSection(item: DraftSectionItem) {
    const c = rec(resolveDeep(item.content, language, fallback, langs));
    const variant = item.variant ?? 'default';
    // v5.0 section background: content.backgroundColor (preset token or
    // custom hex from the editor colour picker). Text colour follows
    // automatically (readableTextOn) unless content.textColor forces it:
    // 'light' = white headings on dark, 'dark' = dark headings on light.
    const secBg = resolveSectionBackground(c.backgroundColor, theme);
    const forcedText = c.textColor === 'light' ? '#ffffff' : c.textColor === 'dark' ? '#0f172a' : null;
    // v7.0 design options (content.* extras from the editor Design block)
    const padY = sectionPaddingY(c.paddingY);
    const animCls = typeof c.animation === 'string' && c.animation ? ` cms-anim-${c.animation}` : '';
    const hideCls = `${c.hideOnMobile ? ' cms-hide-m' : ''}${c.hideOnDesktop ? ' cms-hide-d' : ''}`;
    const radiusMap7: Record<string, string> = { sm: '8px', md: '16px', lg: '24px', full: '9999px' };
    const secRadius = radiusMap7[String(c.borderRadius ?? '')] ?? '';
    const bgImgUrl = c.backgroundImage ? mediaUrl(c.backgroundImage) : '';
    const overlayOp = Math.min(80, Math.max(0, Number(c.bgOverlay) || 0));
    const darkBg7 = Boolean(bgImgUrl && overlayOp >= 40);
    const customCssText = typeof c.customCss === 'string' ? c.customCss.replace(/<\/style/gi, '').replace(/@import[^;]+;/gi, '') : '';
    const effHeadingColor = forcedText ?? (darkBg7 ? '#ffffff' : secBg.hex ? readableTextOn(secBg.hex) : headingColor);
    const effBodyColor = forcedText === '#ffffff' || (!forcedText && darkBg7) || (!forcedText && secBg.hex && readableTextOn(secBg.hex) === '#FFFFFF')
      ? '#e2e8f0'
      : '#334155';
    const heading = (v: unknown, size = 30) =>
      v ? <h2 style={{ fontFamily: headingFont, fontSize: size, lineHeight: 1.2, margin: '0 0 12px', color: effHeadingColor }}>{str(v)}</h2> : null;
    const para = (v: unknown) =>
      v ? <div style={{ color: effBodyColor, lineHeight: 1.65, margin: '0 0 14px' }} dangerouslySetInnerHTML={{ __html: sanitizeRich(str(v)) }} /> : null;
    // v5.0: container width — per-section content.width wins, else the
    // theme's layoutWidth (boxed 1200 / wide 1400 / full viewport-padded).
    const box = containerStyle(c.width, theme?.layoutWidth);
    const aliasId = aliasBySectionId[item.id] ?? '';
    const wrap = (inner: React.ReactNode) => (
      <>
        {customCssText.trim() ? <style>{`#section-${item.id}{${customCssText}}`}</style> : null}
        <section id={`section-${item.id}`} className={`cms-sec${animCls}${hideCls}`} style={{ position: 'relative', overflow: 'hidden', padding: `${padY} 0`, borderRadius: secRadius || undefined, ...(secBg.css ? { background: secBg.css } : {}) }}>
          {bgImgUrl ? (<>
            <div style={{ position: 'absolute', inset: 0, backgroundImage: `url(${bgImgUrl})`, backgroundSize: 'cover', backgroundPosition: 'center' }} />
            {overlayOp ? <div style={{ position: 'absolute', inset: 0, background: `rgba(15,23,42,${overlayOp / 100})` }} /> : null}
          </>) : null}
          <div id={aliasId || undefined} style={{ maxWidth: box.maxWidth, margin: '0 auto', padding: box.padding, position: 'relative' }}>{inner}</div>
          {c.divider === 'wave' ? (
            <svg aria-hidden="true" viewBox="0 0 1440 70" preserveAspectRatio="none" style={{ position: 'absolute', left: 0, right: 0, bottom: -1, width: '100%', height: 48, display: 'block' }}><path d="M0,40 C240,80 480,0 720,30 C960,60 1200,10 1440,40 L1440,70 L0,70 Z" fill="rgba(255,255,255,0.85)" /></svg>
          ) : null}
        </section>
      </>
    );

    const img = (ref: unknown, alt = '', style?: React.CSSProperties) => {
      const url = mediaUrl(ref);
      // v5.0: a missing file hides itself instead of a broken-image icon.
      return url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url}
          alt={alt}
          loading="lazy"
          decoding="async"
          onError={(e) => { e.currentTarget.style.display = 'none'; }}
          style={{ maxWidth: '100%', borderRadius: 12, display: 'block', ...style }}
        />
      ) : null;
    };
    const grid = (min: number): React.CSSProperties => ({ display: 'grid', gridTemplateColumns: `repeat(auto-fit,minmax(min(${min}px,100%),1fr))`, gap: 16 });
    const twoCol: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(320px,100%),1fr))', gap: 32, alignItems: 'center' };

    switch (item.type) {
      case 'header': {
        const navStyle: React.CSSProperties = { color: 'inherit', textDecoration: 'none', fontWeight: 500 };
        // v3.6: uploaded logo image when set (Website settings → Logo),
        // otherwise the site-name text. Broken/missing file → text fallback.
        const brand = logoUrl && !logoFailed ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={logoUrl}
            alt={websiteName}
            onError={() => setLogoFailed(true)}
            style={{ height: 40, maxWidth: 260, width: 'auto', objectFit: 'contain', display: 'block' }}
          />
        ) : (
          <b style={{ fontFamily: headingFont, fontSize: 19, color: headingColor }}>{websiteName}</b>
        );
        // v5.0: menu position — section content.menuPosition wins, else the
        // theme headerLayout (logo-left => menu right, logo-right => menu
        // left, centered). Variant 'centered' still means centered.
        const menuPosRaw = typeof c.menuPosition === 'string' ? c.menuPosition : '';
        const menuPos: 'left' | 'center' | 'right' =
          menuPosRaw === 'left' || menuPosRaw === 'center' || menuPosRaw === 'right'
            ? menuPosRaw
            : variant === 'centered' || theme?.headerLayout === 'centered'
              ? 'center'
              : theme?.headerLayout === 'logo-right'
                ? 'left'
                : 'right';
        const sticky = c.sticky === false ? false : c.sticky === true ? true : theme?.headerSticky !== false;
        // v5.0: language switcher. Hidden only when the header section
        // explicitly turns it off; shown whenever the site has >1 language.
        const showLangs = c.showLanguageSwitcher !== false && langs.length > 1;
        const langSwitcher = showLangs ? (
          <select
            aria-label="Language"
            value={language}
            onChange={(e) => { setOpenPostSlug(null); if (onLanguageChange) onLanguageChange(e.target.value); }}
            style={{ height: 34, borderRadius: 8, border: '1px solid #cbd5e1', padding: '0 8px', fontSize: 13, fontWeight: 600, background: '#fff', color: '#0f172a' }}
          >
            {langs.map((l) => (
              <option key={l} value={l}>{languageLabel(l)}</option>
            ))}
          </select>
        ) : null;
        const annBar = c.announcementText ? (
          <div style={{ background: primary, color: '#fff', textAlign: 'center', padding: '8px 16px', fontSize: 13, fontWeight: 600 }}>
            {str(c.announcementText)}
            {c.announcementHref ? <a href={str(c.announcementHref)} target={isExternalHref(str(c.announcementHref)) ? '_blank' : undefined} rel="noreferrer" onClick={(e) => { e.stopPropagation(); const r = resolveLink(str(c.announcementHref)); if (r.onClick) r.onClick(e); }} style={{ color: '#fff', textDecoration: 'underline' }}>{str(c.announcementLinkLabel ?? 'Learn more')}</a> : null}
          </div>
        ) : null;
        const navLinks = (
          <>
            {renderMenuLinks(menus?.header, navStyle)}
            {langSwitcher}
            {renderButton(c.cta)}
          </>
        );
        const nav = (
          <nav style={{ display: 'flex', gap: 18, alignItems: 'center', flexWrap: 'wrap' }}>{navLinks}</nav>
        );
        const headerBox = containerStyle(c.width, theme?.layoutWidth);
        const headerStyle: React.CSSProperties = {
          padding: '14px 0',
          borderBottom: '1px solid #e2e8f0',
          background: variant === 'transparent' ? 'transparent' : '#ffffff',
          ...(sticky ? { position: 'sticky', top: 0, zIndex: 30, boxShadow: '0 1px 8px rgba(15,23,42,0.06)' } : {}),
        };
        const burger = (
          <button
            type="button"
            aria-label={navOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={navOpen}
            onClick={(e) => { e.stopPropagation(); setNavOpen((v) => !v); }}
            style={{ display: 'none', alignItems: 'center', justifyContent: 'center', width: 38, height: 38, borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer', color: '#0f172a' }}
            className="cms-burger"
          >
            {navOpen ? <XIcon size={18} /> : <MenuIcon size={18} />}
          </button>
        );
        const mobilePanel = navOpen ? (
          <nav style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '12px 0 4px', alignItems: 'flex-start' }}>
            {renderMenuLinks(menus?.header, { ...navStyle, padding: '8px 4px' }, 'mobile')}
            {langSwitcher}
            {renderButton(c.cta)}
          </nav>
        ) : null;
        if (menuPos === 'center') {
          return (
            <header style={headerStyle}>{annBar}
              <div style={{ maxWidth: headerBox.maxWidth, margin: '0 auto', padding: headerBox.padding, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
                {brand}
                <div className="cms-desktop-nav" style={{ display: 'flex', gap: 18, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center' }}>{navLinks}</div>
                {mobilePanel}
              </div>
            </header>
          );
        }
        const flip = menuPos === 'left';
        return (
          <header style={headerStyle}>{annBar}
            <div style={{ maxWidth: headerBox.maxWidth, margin: '0 auto', padding: headerBox.padding }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', alignItems: 'center', flexDirection: flip ? 'row-reverse' : 'row' }}>
                {brand}
                <div className="cms-desktop-nav" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {nav}
                  {burger}
                </div>
              </div>
              {mobilePanel}
            </div>
            <style>{`@media (max-width: 760px){ .cms-desktop-nav nav{display:none !important;} .cms-burger{display:inline-flex !important;} }`}</style>
          </header>
        );
      }
      case 'hero': {
        // REDESIGN v4.2: alignment control (content.align). Unset keeps the
        // variant's own default so existing heroes do not move.
        // v5.0: image side — variants 'image-left' | 'image-right' |
        // 'background', or content.mediaSide ('left'|'right'|'background'|
        // 'top'). Auto: split/image-* keep their side, others stack on top.
        const alignRaw = typeof c.align === 'string' ? c.align : '';
        const mediaSideRaw = typeof c.mediaSide === 'string' ? c.mediaSide : '';
        const mediaSide: 'left' | 'right' | 'background' | 'top' =
          mediaSideRaw === 'left' || mediaSideRaw === 'right' || mediaSideRaw === 'background' || mediaSideRaw === 'top'
            ? mediaSideRaw
            : variant === 'image-left'
              ? 'left'
              : variant === 'image-right' || variant === 'split'
                ? 'right'
                : variant === 'background'
                  ? 'background'
                  : 'top';
        const align: 'left' | 'center' | 'right' =
          alignRaw === 'left' || alignRaw === 'right' || alignRaw === 'center'
            ? alignRaw
            : mediaSide === 'left' || mediaSide === 'right'
              ? 'left'
              : variant === 'split'
                ? 'left'
                : 'center';
        const justify = align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center';
        const buttons = (
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', justifyContent: justify }}>
            {renderButton(c.primaryButton)}
            {renderButton(c.secondaryButton, true)}
          </div>
        );
        const stats = ((c.stats as Array<Record<string, unknown>>) ?? []).filter((x) => x && (x.value != null || x.label));
        const statsHtml = stats.length ? (
          <div style={{ display: 'flex', gap: 32, flexWrap: 'wrap', justifyContent: justify, marginTop: 28 }}>
            {stats.map((x, i) => (
              <div key={i}>
                <div style={{ fontFamily: headingFont, fontSize: 30, fontWeight: 800, color: effHeadingColor }}>{str(x.value)}</div>
                <div style={{ color: effBodyColor, fontSize: 13 }}>{str(x.label)}</div>
              </div>
            ))}
          </div>
        ) : null;
        const badge = c.badge ? (
          <div style={{ marginBottom: 14 }}>
            <span style={{ display: 'inline-block', background: `${primary}1a`, color: primary, border: `1px solid ${primary}55`, borderRadius: 9999, padding: '4px 12px', fontSize: 13, fontWeight: 700 }}>{str(c.badge)}</span>
          </div>
        ) : null;
        const textBlock = (
          <div style={{ textAlign: align }}>
            {badge}
            {heading(c.heading, 40)}
            {para(c.subheading)}
            {buttons}
            {statsHtml}
          </div>
        );
        const heroUrl = mediaUrl(c.image);
        if (variant === 'video') {
          // v7.0: full-bleed background VIDEO hero (direct mp4/webm file);
          // the section image becomes the poster/fallback.
          const videoUrl = str(c.videoUrl).trim();
          const posterUrl = mediaUrl(c.image);
          return (
            <section style={{ position: 'relative', padding: 0, overflow: 'hidden', minHeight: 520, display: 'flex', alignItems: 'center' }}>
              {videoUrl && /\.(mp4|webm)(\?.*)?$/i.test(videoUrl) ? (
                <video autoPlay muted loop playsInline poster={posterUrl || undefined} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}>
                  <source src={videoUrl} type={videoUrl.includes('webm') ? 'video/webm' : 'video/mp4'} />
                </video>
              ) : posterUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={posterUrl} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : null}
              <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(rgba(15,23,42,0.55), rgba(15,23,42,0.55))' }} />
              <div style={{ position: 'relative', width: '100%', padding: '96px 24px' }}>
                <div style={{ textAlign: align, maxWidth: 760, margin: align === 'center' ? '0 auto' : '0' }}>
                  {badge}
                  {c.heading ? <h1 style={{ fontFamily: headingFont, fontSize: 44, lineHeight: 1.15, margin: '0 0 14px', color: '#fff' }}>{str(c.heading)}</h1> : null}
                  {c.subheading ? <div style={{ color: '#e2e8f0', lineHeight: 1.65, margin: '0 0 18px', fontSize: 17 }}>{str(c.subheading)}</div> : null}
                  {buttons}
                  {statsHtml}
                </div>
              </div>
            </section>
          );
        }
        if (mediaSide === 'background') {
          // Full-bleed photo hero: image covers the section, dark overlay
          // keeps white text readable over any photo. Width is full-bleed
          // unless the section explicitly chose a boxed width.
          const bgBox = containerStyle(c.width === 'boxed' || c.width === 'wide' ? c.width : 'full', theme?.layoutWidth === 'boxed' && c.width !== 'full' ? 'full' : theme?.layoutWidth);
          return (
            <section style={{ position: 'relative', padding: '0', overflow: 'hidden' }}>
              {heroUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={heroUrl}
                  alt=""
                  onError={(e) => { e.currentTarget.style.display = 'none'; }}
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', transform: c.parallax ? 'scale(1.15)' : undefined }}
                />
              ) : null}
              <div style={{ position: 'absolute', inset: 0, background: heroUrl ? 'linear-gradient(rgba(15,23,42,0.62), rgba(15,23,42,0.62))' : secondary }} />
              <div style={{ position: 'relative', maxWidth: bgBox.maxWidth, margin: '0 auto', padding: '96px 24px' }}>
                <div style={{ textAlign: align, maxWidth: 760, margin: align === 'center' ? '0 auto' : align === 'right' ? '0 0 0 auto' : '0' }}>
                  {badge}
                  {c.heading ? <h1 style={{ fontFamily: headingFont, fontSize: 44, lineHeight: 1.15, margin: '0 0 14px', color: '#fff' }}>{str(c.heading)}</h1> : null}
                  {c.subheading ? <div style={{ color: '#e2e8f0', lineHeight: 1.65, margin: '0 0 18px', fontSize: 17 }}>{str(c.subheading)}</div> : null}
                  {buttons}
                  {statsHtml}
                </div>
              </div>
            </section>
          );
        }
        if (mediaSide === 'left' || mediaSide === 'right') {
          const fullBleed = box.widthMode === 'full';
          const sideImg = img(c.image, '', fullBleed
            ? { width: '100%', height: '100%', minHeight: 320, objectFit: 'cover', borderRadius: 0 }
            : { width: '100%', aspectRatio: '4/3', objectFit: 'cover', borderRadius: 16 });
          if (sideImg) {
            if (fullBleed) {
              // Edge-to-edge split: photo touches both screen edges.
              const textCell = <div style={{ padding: '56px clamp(20px,4vw,64px)', width: '100%' }}>{textBlock}</div>;
              const imgCell = <div style={{ display: 'flex' }}>{sideImg}</div>;
              return (
                <section style={{ padding: 0 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(320px,100%),1fr))', alignItems: 'stretch' }}>
                    {mediaSide === 'left' ? imgCell : textCell}
                    {mediaSide === 'left' ? textCell : imgCell}
                  </div>
                </section>
              );
            }
            return wrap(
              <div style={twoCol}>
                {mediaSide === 'left' ? (<><div>{sideImg}</div><div>{textBlock}</div></>) : (<><div>{textBlock}</div><div>{sideImg}</div></>)}
              </div>,
            );
          }
          return wrap(textBlock);
        }
        const heroImg = img(c.image, '', { width: '100%', maxWidth: box.widthMode === 'full' ? '100%' : 720, aspectRatio: '16/9', objectFit: 'cover', margin: align === 'center' ? '24px auto 0' : '24px 0 0', borderRadius: 16 });
        if (variant === 'minimal') {
          return wrap(
            <div style={{ textAlign: align, maxWidth: 760, margin: align === 'center' ? '0 auto' : '0' }}>
              {badge}
              {heading(c.heading, 34)}
              {para(c.subheading)}
              {buttons}
              {heroImg}
            </div>,
          );
        }
        // centered (default)
        return wrap(
          <div style={{ textAlign: align }}>
            {badge}
            {heading(c.heading, 40)}
            {para(c.subheading)}
            {buttons}
            {heroImg}
          </div>,
        );
      }
      case 'about': {
        const textBlock = (<>{heading(c.heading)}{para(c.body)}</>);
        const imageBlock = img(c.image, '', { width: '100%', aspectRatio: '4/3', objectFit: 'cover', borderRadius: 16 });
        if (imageBlock) {
          return wrap(
            <div style={twoCol}>
              {variant === 'reverse' ? (<><div>{imageBlock}</div><div>{textBlock}</div></>) : (<><div>{textBlock}</div><div>{imageBlock}</div></>)}
            </div>,
          );
        }
        return wrap(textBlock);
      }
      case 'services': {
        if (variant === 'list') {
          return wrap(<>
            {heading(c.heading)}
            {para(c.intro)}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {arr(c.items).map((it, i) => (
                <div key={i} style={{ display: 'flex', gap: 18, alignItems: 'flex-start', border: '1px solid #e2e8f0', borderRadius: 12, padding: 16 }}>
                  <div style={{ flexShrink: 0 }}>{img(it.image, str(it.title), { width: 120, height: 90, objectFit: 'cover', borderRadius: 8, marginTop: 0 })}</div>
                  <div style={{ flex: 1 }}>
                    {sectionIcon(it.icon) ? <div style={{ fontSize: 26, marginBottom: 8 }}>{sectionIcon(it.icon)}</div> : null}
                    <b style={{ fontFamily: headingFont }}>{str(it.title)}</b>
                    <p style={{ color: '#475569', lineHeight: 1.55, margin: '4px 0 8px' }}>{str(it.description)}</p>
                    {renderButton(it.link)}
                  </div>
                </div>
              ))}
            </div>
          </>);
        }
        return wrap(<>
          {heading(c.heading)}
          {para(c.intro)}
          <div style={grid(240)}>
            {arr(c.items).map((it, i) => (
              <div key={i} style={{ border: '1px solid #e2e8f0', borderRadius: 12, padding: variant === 'cards' ? 0 : 18, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                <div style={{ padding: variant === 'cards' ? 18 : 0 }}>
                  {variant !== 'cards' && img(it.image, str(it.title), { width: '100%', height: 150, objectFit: 'cover', borderRadius: 8 })}
                </div>
                {variant === 'cards' && img(it.image, str(it.title), { width: '100%', height: 160, objectFit: 'cover', borderRadius: 0 })}
                <div style={{ padding: variant === 'cards' ? '0 18px 18px' : 0, display: 'flex', flexDirection: 'column', flex: 1 }}>
                  {sectionIcon(it.icon) ? <div style={{ fontSize: 26, marginBottom: 8 }}>{sectionIcon(it.icon)}</div> : null}
                  <b style={{ fontFamily: headingFont, display: 'block', marginTop: variant === 'cards' ? 0 : 10, marginBottom: 4, overflowWrap: 'anywhere' }}>{str(it.title)}</b>
                  <p style={{ color: '#475569', lineHeight: 1.55 }}>{str(it.description)}</p>
                  {/* v5.0: buttons align along the bottom of equal-height cards */}
                  <div style={{ marginTop: 'auto', paddingTop: 8 }}>{renderButton(it.link)}</div>
                </div>
              </div>
            ))}
          </div>
        </>);
      }
      case 'gallery': {
        if (variant === 'carousel') {
          return wrap(<>
            {heading(c.heading)}
            <div style={{ display: 'flex', gap: 14, overflowX: 'auto', paddingBottom: 8 }}>
              {arr(c.images).map((im, i) => (
                <figure key={i} style={{ margin: 0, flexShrink: 0, width: 300 }}>
                  {img(im.image, str(im.caption), { width: 300, height: 210, objectFit: 'cover' })}
                  {im.caption ? <figcaption style={{ color: '#64748b', fontSize: 13, marginTop: 6 }}>{str(im.caption)}</figcaption> : null}
                </figure>
              ))}
            </div>
          </>);
        }
        return wrap(<>
          {heading(c.heading)}
          <div style={grid(220)}>
            {arr(c.images).map((im, i) => (
              <figure key={i} style={{ margin: 0 }}>
                {img(im.image, str(im.caption), { width: '100%', height: 180, objectFit: 'cover' })}
                {im.caption ? <figcaption style={{ color: '#64748b', fontSize: 13, marginTop: 6 }}>{str(im.caption)}</figcaption> : null}
              </figure>
            ))}
          </div>
        </>);
      }
      case 'testimonials': {
        const list = arr(c.items);
        // v3.8: strip one layer of surrounding quotes so rendered “” doesn't double up.
        const cleanQuote = (v: unknown): string =>
          str(v).trim().replace(/^["“”'‘’\s]+/, '').replace(/["“”'‘’\s]+$/, '');
        if (variant === 'list') {
          return wrap(<>
            {heading(c.heading)}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {list.map((it, i) => (
                <blockquote key={i} style={{ margin: 0, borderRadius: 12, padding: 20, background: '#f8fafc', borderLeft: `4px solid ${primary}` }}>
                  {starRating(it.rating) ? <div style={{ color: '#f59e0b', fontSize: 18, letterSpacing: 2, marginBottom: 8 }}>{starRating(it.rating)}</div> : null}
                  <p style={{ fontSize: 17, lineHeight: 1.6, margin: '0 0 8px' }}>&ldquo;{cleanQuote(it.quote)}&rdquo;</p>
                  <b>{str(it.name)}</b>
                  {it.role ? <span style={{ color: '#64748b' }}> · {str(it.role)}</span> : null}
                </blockquote>
              ))}
            </div>
          </>);
        }
        return wrap(<>
          {heading(c.heading)}
          <div style={grid(260)}>
            {list.map((it, i) => (
              <blockquote key={i} style={{ margin: 0, border: '1px solid #e2e8f0', borderRadius: 12, padding: 20, background: '#f8fafc' }}>
                {starRating(it.rating) ? <div style={{ color: '#f59e0b', fontSize: 18, letterSpacing: 2, marginBottom: 8 }}>{starRating(it.rating)}</div> : null}
                  <p style={{ fontSize: 17, lineHeight: 1.6, margin: '0 0 8px' }}>&ldquo;{cleanQuote(it.quote)}&rdquo;</p>
                <b>{str(it.name)}</b>
                {it.role ? <div style={{ color: '#64748b', fontSize: 13 }}>{str(it.role)}</div> : null}
              </blockquote>
            ))}
          </div>
        </>);
      }
      case 'team': {
        const members = arr(c.members);
        if (variant === 'list') {
          return wrap(<>
            {heading(c.heading)}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              {members.map((m, i) => (
                <div key={i} style={{ display: 'flex', gap: 18, alignItems: 'flex-start' }}>
                  <div style={{ flexShrink: 0 }}>{img(m.photo, str(m.name), { width: 96, height: 96, objectFit: 'cover', borderRadius: 9999, marginTop: 0 })}</div>
                  <div>
                    <b style={{ fontFamily: headingFont }}>{str(m.name)}</b>
                    <div style={{ color: primary, fontSize: 13, fontWeight: 600 }}>{str(m.role)}</div>
                    <p style={{ color: '#475569', lineHeight: 1.55, margin: '4px 0 0' }}>{str(m.bio)}</p>
                  </div>
                </div>
              ))}
            </div>
          </>);
        }
        return wrap(<>
          {heading(c.heading)}
          <div style={grid(210)}>
            {members.map((m, i) => (
              <div key={i} style={{ textAlign: 'center' }}>
                {img(m.photo, str(m.name), { width: '100%', height: 220, objectFit: 'cover', borderRadius: 12 })}
                <b style={{ display: 'block', marginTop: 8 }}>{str(m.name)}</b>
                <div style={{ color: primary, fontSize: 13, fontWeight: 600 }}>{str(m.role)}</div>
                <p style={{ color: '#475569', lineHeight: 1.55 }}>{str(m.bio)}</p>
              </div>
            ))}
          </div>
        </>);
      }
      case 'faq': {
        const items = arr(c.items);
        const details = (it: Rec, i: number) => (
          // v5.0: first answer starts open so visitors (and screenshots)
          // immediately see that answers exist — the rest stay collapsed.
          <details key={i} open={i === 0} style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: '10px 12px', marginBottom: 8 }}>
            <summary style={{ fontWeight: 600, cursor: 'pointer' }}>{str(it.question)}</summary>
            <div style={{ marginTop: 8, color: '#334155', lineHeight: 1.6 }} dangerouslySetInnerHTML={{ __html: sanitizeRich(str(it.answer)) }} />
          </details>
        );
        return wrap(<>
          {heading(c.heading)}
          {variant === 'two-column'
            ? <div style={grid(380)}>{items.map(details)}</div>
            : items.map(details)}
        </>);
      }
      case 'cta': {
        if (variant === 'banner') {
          return (
            <section style={{ background: primary, padding: '52px 22px' }}>
              <div style={{ maxWidth: 860, margin: '0 auto', textAlign: 'center', color: '#fff' }}>
                {c.heading ? <h2 style={{ fontFamily: headingFont, fontSize: 32, lineHeight: 1.2, margin: '0 0 12px', color: '#fff' }}>{str(c.heading)}</h2> : null}
                {c.body ? <div style={{ lineHeight: 1.65, margin: '0 0 16px', color: '#e0e7ff' }} dangerouslySetInnerHTML={{ __html: sanitizeRich(str(c.body)) }} /> : null}
                {renderButton(c.button)}
              </div>
            </section>
          );
        }
        return wrap(<div style={{ textAlign: 'center', maxWidth: 720, margin: '0 auto' }}>{heading(c.heading)}{para(c.body)}{renderButton(c.button)}</div>);
      }
      case 'contact': {
        const wanted = arr(c.locationIds).map((v: unknown) => String((v as Rec)?.id ?? v));
        const locs = (locations ?? []).filter((l) => wanted.length === 0 || wanted.includes(String(l.id)));
        // v5.0: render the REAL form selected in this section (Forms module),
        // all field types, required marks, validation and a success state.
        // Previously only locations rendered and the form never appeared.
        const wantedFormId = c.formId ? String(c.formId) : '';
        const form = wantedFormId
          ? (forms ?? []).find((f) => String(f.id) === wantedFormId)
          : (forms ?? [])[0];
        const inputStyle: React.CSSProperties = { width: '100%', boxSizing: 'border-box', border: '1px solid #cbd5e1', borderRadius: radius, padding: '10px 12px', fontSize: 15, background: '#fff', color: '#0f172a' };
        const renderField = (f: DraftFormField) => {
          const label = tr(f.label, language, fallback) || f.id;
          const placeholder = tr(f.placeholder, language, fallback);
          const req = f.required ? ' *' : '';
          const common = { id: `cms-field-${form?.id}-${f.id}`, name: f.id, required: !!f.required, style: inputStyle, placeholder } as const;
          let control: React.ReactNode = null;
          if (f.type === 'textarea') control = <textarea {...common} rows={4} />;
          else if (f.type === 'select') {
            control = (
              <select {...common}>
                <option value="">{placeholder || '—'}</option>
                {(f.options ?? []).map((o) => <option key={o.value} value={o.value}>{tr(o.label, language, fallback)}</option>)}
              </select>
            );
          } else if (f.type === 'radio' || f.type === 'checkbox') {
            control = (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {(f.options ?? []).map((o) => (
                  <label key={o.value} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14, color: '#334155' }}>
                    <input type={f.type} name={f.id} value={o.value} required={!!f.required} /> {tr(o.label, language, fallback)}
                  </label>
                ))}
                {(f.options ?? []).length === 0 ? <input type={f.type} name={f.id} value="yes" required={!!f.required} /> : null}
              </div>
            );
          } else if (f.type === 'file') control = <input {...common} type="file" />;
          else if (f.type === 'date') control = <input {...common} type="date" />;
          else if (f.type === 'number') control = <input {...common} type="number" />;
          else if (f.type === 'phone') control = <input {...common} type="tel" />;
          else if (f.type === 'email') control = <input {...common} type="email" />;
          else control = <input {...common} type="text" />;
          return (
            <label key={f.id} style={{ display: 'block', marginBottom: 14 }}>
              <span style={{ display: 'block', fontWeight: 600, fontSize: 14, marginBottom: 6 }}>{label}{req}</span>
              {control}
            </label>
          );
        };
        const formBlock = !form ? (
          <p style={{ color: '#64748b', border: '1.5px dashed #cbd5e1', borderRadius: 12, padding: 16 }}>
            No form selected yet — create one in the Forms module, then pick it in this section&apos;s <b>Form</b> field.
          </p>
        ) : sentFormIds[form.id] ? (
          <div role="status" style={{ border: '1px solid #86efac', background: '#f0fdf4', color: '#166534', borderRadius: 12, padding: 18, fontWeight: 600 }}>
            {tr(form.successMessage, language, fallback) || 'Thank you! Your message has been sent.'}
          </div>
        ) : (
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => { e.preventDefault(); setSentFormIds((s) => ({ ...s, [form.id]: true })); }}
            style={{ border: '1px solid #e2e8f0', borderRadius: 12, padding: 20, background: '#fff' }}
          >
            <input type="text" name="_hp" tabIndex={-1} autoComplete="off" hidden readOnly />
            {(form.fields ?? []).map(renderField)}
            <button type="submit" style={{ ...btnStyle(), border: 'none', cursor: 'pointer', fontSize: 15 }}>
              Send message
            </button>
            <div style={{ color: '#94a3b8', fontSize: 12, marginTop: 10 }}>
              Preview only — on the published site this submits to your Forms inbox.
            </div>
          </form>
        );
        const locBlocks = locs.map((l) => (
          <div key={l.id} style={{ border: '1px solid #e2e8f0', borderRadius: 12, padding: 16, marginBottom: 12 }}>
            <b style={{ fontFamily: headingFont }}>{tr(l.name, language, fallback)}</b>
            <div style={{ color: '#334155', lineHeight: 1.6, marginTop: 6 }}>{tr(l.address, language, fallback)}</div>
          </div>
        ));
        const headBlock = (<>{heading(c.heading)}{para(c.intro)}</>);
        if (variant === 'split' || variant === 'form') {
          return wrap(<>
            {headBlock}
            <div style={twoCol}>
              <div>{locBlocks.length ? locBlocks : <p style={{ color: '#64748b' }}>Add a location in Contact &amp; Locations, or just use the form.</p>}</div>
              <div>{formBlock}</div>
            </div>
          </>);
        }
        return wrap(<>
          {headBlock}
          {locBlocks}
          {formBlock}
        </>);
      }
      case 'blog-listing': {
        const per = Math.min(50, Math.max(1, Number(c.postsPerPage) || 3));
        const wanted = catOverride && catOverride.sig === String(items[0]?.id ?? '') ? catOverride.catId : c.categoryId ? String(c.categoryId) : '';
        const visible = (posts ?? [])
          .filter((p) => !wanted || (p.categoryIds ?? []).map(String).includes(wanted))
          .slice(0, per);
        // v3.7: real blog cards — featured image, date, excerpt, Read more.
        const postDate = (v: unknown): string => {
          if (!v) return '';
          const d = new Date(String(v));
          return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
        };
        const readMore = (p: DraftPost) => {
          const slug = tr(p.slug, language, fallback);
          return (
            <a
              href={slug ? `/blog/${slug.replace(/^\/+/, '')}` : '#'}
              // v5.0: opens the real post detail view inside the preview.
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); if (slug) setOpenPostSlug(slug); }}
              style={{ color: primary, fontWeight: 600, fontSize: 13, textDecoration: 'none' }}
            >
              Read more →
            </a>
          );
        };
        const postTitle = (p: DraftPost) => (
          <b style={{ fontFamily: headingFont }}>{tr(p.title, language, fallback)}</b>
        );
        const postMeta = (p: DraftPost) => {
          const meta = [postDate(p.publishedAt), readingMinutes(tr(p.body, language, fallback)) + ' min read'].filter(Boolean).join(' · ');
          return <div style={{ color: primary, fontSize: 12, fontWeight: 600, marginBottom: 4 }}>{meta}</div>;
        };
        if (visible.length === 0) {
          return wrap(<>
            {heading(c.heading)}
            <p style={{ color: '#64748b' }}>
              {(posts ?? []).length === 0
                ? 'No blog posts yet — create one in Blog, then it appears here.'
                : 'No posts in this category yet.'}
            </p>
          </>);
        }
        if (variant === 'list') {
          return wrap(<>
            {heading(c.heading)}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {visible.map((p) => (
                <article key={p.id} style={{ display: 'flex', gap: 16, border: '1px solid #e2e8f0', borderRadius: 12, padding: 16 }}>
                  {p.featuredImageId != null ? (
                    <div style={{ flexShrink: 0 }}>{img(String(p.featuredImageId), tr(p.title, language, fallback), { width: 160, height: 120, objectFit: 'cover', borderRadius: 8, marginTop: 0 })}</div>
                  ) : null}
                  <div style={{ flex: 1 }}>
                    {postMeta(p)}
                    {postTitle(p)}
                    <p style={{ color: '#475569', lineHeight: 1.55, margin: '6px 0 8px' }}>{tr(p.excerpt, language, fallback)}</p>
                    {readMore(p)}
                  </div>
                </article>
              ))}
            </div>
          </>);
        }
        return wrap(<>
          {heading(c.heading)}
          <div style={grid(250)}>
            {visible.map((p) => (
              <article key={p.id} style={{ border: '1px solid #e2e8f0', borderRadius: 12, overflow: 'hidden' }}>
                {p.featuredImageId != null ? img(String(p.featuredImageId), tr(p.title, language, fallback), { width: '100%', height: 160, objectFit: 'cover', borderRadius: 0 }) : null}
                <div style={{ padding: 16 }}>
                  {postMeta(p)}
                  {postTitle(p)}
                  <p style={{ color: '#475569', lineHeight: 1.55, margin: '6px 0 8px' }}>{tr(p.excerpt, language, fallback)}</p>
                  {readMore(p)}
                </div>
              </article>
            ))}
          </div>
        </>);
      }
      case 'pricing': {
        // v7.0: plan cards, optional monthly/yearly toggle, Popular badge.
        const plans = arr(c.plans).filter((p) => p && p.name);
        const hasToggle = plans.some((p) => str(p.priceMonthly).trim() && str(p.priceYearly).trim());
        return wrap(<>
          {heading(c.heading)}
          {para(c.subheading ?? c.body)}
          {hasToggle ? (
            <div style={{ textAlign: 'center', marginBottom: 22 }}>
              <label style={{ display: 'inline-flex', gap: 10, alignItems: 'center', fontWeight: 600, color: effHeadingColor }}>
                <span>Monthly</span>
                <input type="checkbox" checked={billYearly} onClick={(e) => e.stopPropagation()} onChange={(e) => setBillYearly(e.target.checked)} style={{ width: 20, height: 20, accentColor: primary }} />
                <span>Yearly</span>
              </label>
            </div>
          ) : null}
          <div style={grid(260)}>
            {plans.map((p, i) => {
              const hl = p.highlight === true || str(p.highlight) === 'true';
              const price = billYearly && str(p.priceYearly).trim() ? str(p.priceYearly) : str(p.priceMonthly) || str(p.priceYearly) || '—';
              return (
                <div key={i} style={{ border: hl ? `2px solid ${primary}` : '1px solid #e2e8f0', borderRadius: 16, padding: 28, display: 'flex', flexDirection: 'column', position: 'relative', boxShadow: hl ? '0 18px 40px rgba(15,23,42,0.12)' : undefined }}>
                  {hl ? <span style={{ position: 'absolute', top: -13, left: '50%', transform: 'translateX(-50%)', background: primary, color: '#fff', borderRadius: 9999, padding: '3px 12px', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap' }}>Popular</span> : null}
                  <b style={{ fontFamily: headingFont, fontSize: 19, color: effHeadingColor }}>{str(p.name)}</b>
                  <div style={{ fontFamily: headingFont, fontSize: 38, fontWeight: 800, margin: '10px 0 2px', color: effHeadingColor }}>{price}</div>
                  <div style={{ color: effBodyColor, fontSize: 13, marginBottom: 14 }}>{str(p.period)}</div>
                  <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 20px', display: 'flex', flexDirection: 'column', gap: 8, color: effBodyColor, fontSize: 14 }}>
                    {arr(p.features).map((f, fi) => <li key={fi}>✓ {str(f)}</li>)}
                  </ul>
                  <div style={{ marginTop: 'auto' }}>{renderButton(p.cta, !hl)}</div>
                </div>
              );
            })}
            {plans.length === 0 ? <p style={{ color: '#64748b' }}>Add plans in the editor.</p> : null}
          </div>
        </>);
      }
      case 'countdown': {
        // v7.0 countdown, v7.1: ticks inside CountdownUnits below.
        const targetMs = new Date(str(c.targetDate)).getTime();
        return wrap(
          <div style={{ textAlign: 'center', maxWidth: 760, margin: '0 auto' }}>
            {heading(c.heading)}
            {para(c.body)}
            <CountdownUnits targetMs={targetMs} primary={primary} headingFont={headingFont} color={effBodyColor} />
            {renderButton(c.button)}
          </div>,
        );
      }
      case 'newsletter': {
        // v7.0: email capture; preview-only success state (the published
        // renderer posts to the real form endpoint like Contact does).
        const wantedId = c.formId ? String(c.formId) : '';
        const formsList = forms ?? [];
        const emailish = formsList.find((f) => (f.fields ?? []).some((x) => x.type === 'email') && (f.fields ?? []).filter((x) => x.required).every((x) => x.type === 'email'))
          ?? formsList.find((f) => (f.fields ?? []).some((x) => x.type === 'email'))
          ?? formsList[0];
        const form = (wantedId ? formsList.find((f) => String(f.id) === wantedId) : undefined) ?? emailish;
        const emailField = (form?.fields ?? []).find((x) => x.type === 'email');
        const sent = form ? newsSent[form.id] : false;
        return wrap(
          <div style={{ textAlign: 'center', maxWidth: 640, margin: '0 auto' }}>
            {heading(c.heading)}
            {para(c.body)}
            <div style={{ marginTop: 18 }}>
              {!form ? <p style={{ color: '#64748b' }}>Create a form in the Forms module to collect emails here.</p>
                : sent ? <div role="status" style={{ border: '1px solid #86efac', background: '#f0fdf4', color: '#166534', borderRadius: 12, padding: 18, fontWeight: 600 }}>{tr(form.successMessage, language, fallback) || 'Thank you! You are subscribed.'}</div>
                : (
                  <form onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); setNewsSent((s) => ({ ...s, [form.id]: true })); }} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center', maxWidth: 540, margin: '0 auto' }}>
                    <input type="email" name={emailField?.id ?? 'email'} required placeholder={tr(emailField?.placeholder, language, fallback) || 'Your email address'} style={{ flex: 1, minWidth: 'min(260px,100%)', boxSizing: 'border-box', border: '1px solid #cbd5e1', borderRadius: radius, padding: '12px 14px', fontSize: 15, background: '#fff', color: '#0f172a' }} />
                    <button type="submit" style={{ ...btnStyle(), border: 'none', cursor: 'pointer', fontSize: 15 }}>{str(c.buttonLabel) || 'Subscribe'}</button>
                  </form>
                )}
            </div>
          </div>,
        );
      }
      case 'logo-cloud': {
        // v7.0: scrolling logo strip (marquee) or static grid.
        const logos = arr(c.logos).filter((l) => l && (l.name || l.image));
        const logoItem = (l: Rec, i: number) => {
          const u = mediaUrl(l.image);
          return (
            <span key={i} style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
              {u ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={u} alt={str(l.name)} onError={(e) => { e.currentTarget.style.display = 'none'; }} style={{ height: 36, width: 'auto', maxWidth: 160, objectFit: 'contain', opacity: 0.75 }} />
              ) : <b style={{ fontFamily: headingFont, fontSize: 19, color: effHeadingColor, opacity: 0.7, whiteSpace: 'nowrap' }}>{str(l.name)}</b>}
            </span>
          );
        };
        return wrap(<>
          {heading(c.heading)}
          {variant === 'grid' ? (
            <div style={{ display: 'flex', gap: 36, flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', padding: '8px 0' }}>{logos.map(logoItem)}</div>
          ) : (
            <div style={{ overflow: 'hidden' }}>
              <div className="cms-marquee-track" style={{ padding: '10px 0' }}>{[...logos, ...logos].map(logoItem)}</div>
            </div>
          )}
          {logos.length === 0 ? <p style={{ color: '#64748b' }}>Add logos in the editor.</p> : null}
        </>);
      }
      case 'embed': {
        const kind = str(c.kind);
        const url = str(c.url);
        // v5.0: normalize the URL before embedding. A YouTube watch URL or
        // youtu.be/Shorts link in an <iframe> shows a grey broken box (the
        // screenshot bug) — normalizeEmbedUrl rewrites it to /embed/ID,
        // maps Vimeo, and plays direct mp4/webm in a <video> instead.
        const embed = kind === 'html' ? null : normalizeEmbedUrl(kind, url);
        const frameStyle: React.CSSProperties = { width: '100%', aspectRatio: '16/9', border: 0, borderRadius: 12, display: 'block' };
        return wrap(<>
          {heading(c.heading)}
          {kind === 'html' ? (
            <div dangerouslySetInnerHTML={{ __html: sanitizeRich(str(c.html)) }} />
          ) : embed?.kind === 'file' ? (
            <video controls playsInline preload="metadata" poster={undefined} style={{ ...frameStyle, height: 'auto' }}>
              <source src={embed.src} />
            </video>
          ) : embed ? (
            <iframe
              title={embed.kind === 'map' ? 'Map' : 'Video'}
              src={embed.src}
              loading="lazy"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
              style={embed.kind === 'map' ? { ...frameStyle, aspectRatio: 'auto', height: 340 } : frameStyle}
            />
          ) : url ? (
            <a href={url} target="_blank" rel="noreferrer" style={{ display: 'flex', alignItems: 'center', gap: 8, border: '1px dashed #cbd5e1', borderRadius: 12, padding: '16px 18px', color: primary, fontWeight: 600, textDecoration: 'none' }}>
              <ExternalLink size={16} /> {kind === 'map' ? 'Map embed' : 'Video embed'} — open external embed
            </a>
          ) : null}
        </>);
      }
      case 'footer': {
        const primaryLoc = locations?.find((l) => l.isPrimary);
        // v5.0: normalize socials — "@handle", bare handles and
        // protocol-less domains become real links (Twitter/X first-class).
        const socials = arr(c.social)
          .map((s) => ({ network: socialNetwork(s.network), href: socialHref(s.network, s.url) }))
          .filter((s) => s.href);
        const layout = variant === 'simple' ? 'simple' : theme?.footerLayout === 'simple' && variant !== 'columns' ? 'simple' : 'columns';
        const footerBox = containerStyle(c.width, theme?.layoutWidth);
        const year = new Date().getFullYear();
        const copyright = str(c.copyright) || `© ${year} ${websiteName}. All rights reserved.`;
        const menuCol = (
          <div>
            <b style={{ color: '#fff', display: 'block', marginBottom: 10 }}>Menu</b>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {renderMenuLinks(menus?.footer, { color: 'inherit', textDecoration: 'none', fontWeight: 500 }, 'footer')}
            </div>
          </div>
        );
        const socialCol = socials.length > 0 ? (
          <div>
            <b style={{ color: '#fff', display: 'block', marginBottom: 10 }}>Follow us</b>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {socials.map((s, i) => (
                <a
                  key={i}
                  href={s.href as string}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  style={{ border: '1px solid rgba(255,255,255,0.4)', borderRadius: 9999, padding: '4px 12px', color: '#fff', textDecoration: 'none', fontSize: 13, fontWeight: 600 }}
                >
                  {s.network.label}
                </a>
              ))}
            </div>
          </div>
        ) : null;
        const locCol = c.showPrimaryLocation && primaryLoc ? (
          <div>
            <b style={{ color: '#fff', display: 'block', marginBottom: 10 }}>{tr(primaryLoc.name, language, fallback)}</b>
            <div style={{ lineHeight: 1.6 }}>{tr(primaryLoc.address, language, fallback)}</div>
          </div>
        ) : null;
        return (
          <footer style={{ background: secondary, color: '#e2e8f0', padding: '44px 0 26px' }}>
            <div style={{ maxWidth: footerBox.maxWidth, margin: '0 auto', padding: footerBox.padding }}>
              {layout === 'columns' ? (
                <div style={grid(220)}>
                  <div>
                    <b style={{ color: '#fff', fontFamily: headingFont, fontSize: 18 }}>{websiteName}</b>
                    {c.text ? <p style={{ lineHeight: 1.6, margin: '10px 0' }}>{str(c.text)}</p> : null}
                  </div>
                  {menuCol}
                  {locCol}
                  {socialCol}
                </div>
              ) : (
                <div>
                  <b style={{ color: '#fff' }}>{websiteName}</b>
                  {c.text ? <p style={{ lineHeight: 1.6, margin: '10px 0' }}>{str(c.text)}</p> : null}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0 12px' }}>
                    {renderMenuLinks(menus?.footer, { color: 'inherit', textDecoration: 'none', fontWeight: 500, marginRight: 18 }, 'footer')}
                  </div>
                  {socialCol}
                  {locCol}
                </div>
              )}
              <div style={{ borderTop: '1px solid rgba(255,255,255,0.25)', marginTop: 26, paddingTop: 16, fontSize: 13, display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between' }}>
                <span>{copyright}</span>
                {langs.length > 1 ? <span>{langs.map(languageLabel).join(' · ')}</span> : null}
              </div>
            </div>
          </footer>
        );
      }
      default:
        return wrap(<p style={{ color: '#64748b' }}>[{item.type} section]</p>);
    }
  }

  // v5.0: blog post DETAIL view inside the draft preview (Read more / POST
  // menu links). Header + footer sections stay in place around the post,
  // exactly like /api/preview?post=<slug> on the published preview.
  const activePost = openPostSlug
    ? (posts ?? []).find((p) => tr(p.slug, language, fallback) === openPostSlug || tr(p.slug, fallback, fallback) === openPostSlug)
    : undefined;
  const postDetail = activePost ? (() => {
    const headerItem = items.find((i) => i.type === 'header');
    const footerItem = items.find((i) => i.type === 'footer');
    const title = tr(activePost.title, language, fallback);
    const slugNow = tr(activePost.slug, language, fallback);
    const postUrl = shareBaseUrl
      ? `${shareBaseUrl.replace(/\/$/, '')}/blog/${slugNow.replace(/^\/+/, '')}`
      : typeof window !== 'undefined'
        ? `${window.location.origin}/blog/${slugNow.replace(/^\/+/, '')}`
        : `/blog/${slugNow.replace(/^\/+/, '')}`;
    const dateStr = activePost.publishedAt && !Number.isNaN(new Date(activePost.publishedAt).getTime())
      ? new Date(activePost.publishedAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
      : '';
    const meta = [dateStr, activePost.author?.name, readingMinutes(tr(activePost.body, language, fallback)) + ' min read'].filter(Boolean).join(' · ');
    const bodyRaw = tr(activePost.body, language, fallback);
    const bodyNode = bodyRaw
      ? /</.test(bodyRaw)
        ? <div style={{ lineHeight: 1.7, color: '#1e293b' }} dangerouslySetInnerHTML={{ __html: sanitizeRich(bodyRaw) }} />
        : bodyRaw.split(/\n{2,}/).map((paraText, i) => (
          <p key={i} style={{ lineHeight: 1.7, color: '#1e293b', margin: '0 0 14px' }}>{paraText}</p>
        ))
      : null;
    const featuredUrl = activePost.featuredImageId != null ? mediaUrl(String(activePost.featuredImageId)) : '';
    return (
      <>
        {headerItem ? renderSection(headerItem) : null}
        <section style={{ padding: '44px 0' }}>
          <div style={{ maxWidth: 760, margin: '0 auto', padding: '0 24px' }}>
            <a
              href="#"
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpenPostSlug(null); }}
              style={{ color: primary, fontWeight: 600, fontSize: 13, textDecoration: 'none' }}
            >
              ← Back to site
            </a>
            <h1 style={{ fontFamily: headingFont, fontSize: 38, lineHeight: 1.15, margin: '16px 0 8px', color: headingColor }}>{title}</h1>
            {meta ? <div style={{ color: '#64748b', fontSize: 13, marginBottom: 20 }}>{meta}</div> : null}
            {featuredUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={featuredUrl} alt={title} loading="eager" fetchPriority="high" decoding="async" onError={(e) => { e.currentTarget.style.display = 'none'; }} style={{ width: '100%', aspectRatio: '16/9', objectFit: 'cover', borderRadius: 16, display: 'block', marginBottom: 24 }} />
            ) : null}
            {tr(activePost.excerpt, language, fallback) ? (
              <p style={{ fontSize: 17, lineHeight: 1.65, color: '#334155' }}>{tr(activePost.excerpt, language, fallback)}</p>
            ) : null}
            {bodyNode}
            <div style={{ borderTop: '1px solid #e2e8f0', marginTop: 28, paddingTop: 18, display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: '#64748b' }}>Share:</span>
              {shareUrls(title, postUrl).map((s) => (
                <a key={s.network} href={s.href} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} style={{ border: `1px solid ${primary}`, color: primary, borderRadius: 9999, padding: '4px 12px', fontSize: 13, fontWeight: 600, textDecoration: 'none' }}>
                  {s.label}
                </a>
              ))}
            </div>
          </div>
        </section>
        {footerItem ? renderSection(footerItem) : null}
      </>
    );
  })() : null;

  return (
    <div className="flex h-full flex-col bg-white">
      <div className="flex shrink-0 items-center gap-2 border-b border-gray-200 bg-gray-50 px-4 py-2 text-xs text-gray-500">
        <Eye size={14} className="text-indigo-500" />
        <span className="font-medium text-gray-600">Live preview</span>
        <span className="hidden sm:inline">— updates instantly as you edit · click a section to select it</span>
        <span className="ml-auto">{items.length} visible section{items.length === 1 ? '' : 's'}</span>
      </div>
      <div
        ref={scrollRef}
        dir={isRtlLanguage(language) ? 'rtl' : 'ltr'}
        className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden"
        style={{ fontFamily: `${bodyFont}, system-ui, sans-serif`, color: '#0f172a' }}
      >
        <style>{`@media(max-width:760px){.cms-hide-m{display:none !important}}@media(min-width:761px){.cms-hide-d{display:none !important}}@keyframes cms-fade-up{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:none}}@keyframes cms-fade-in{from{opacity:0}to{opacity:1}}@keyframes cms-slide-left{from{opacity:0;transform:translateX(-24px)}to{opacity:1;transform:none}}@keyframes cms-slide-right{from{opacity:0;transform:translateX(24px)}to{opacity:1;transform:none}}@keyframes cms-zoom-in{from{opacity:0;transform:scale(.96)}to{opacity:1;transform:none}}.cms-anim-fade-up{animation:cms-fade-up .7s ease both}.cms-anim-fade-in{animation:cms-fade-in .7s ease both}.cms-anim-slide-left{animation:cms-slide-left .7s ease both}.cms-anim-slide-right{animation:cms-slide-right .7s ease both}.cms-anim-zoom-in{animation:cms-zoom-in .7s ease both}@keyframes cms-marquee{from{transform:translateX(0)}to{transform:translateX(-50%)}}.cms-marquee-track{display:flex;gap:48px;width:max-content;animation:cms-marquee 24s linear infinite}`}</style>
        {postDetail ?? (items.length === 0 ? (
          <div style={{ margin: 28, border: '1.5px dashed #cfd6e4', borderRadius: 16, padding: '48px 20px', textAlign: 'center', color: '#64748b' }}>
            No visible sections yet. Add a section from the left panel — hidden sections stay hidden, just like the live site.
          </div>
        ) : (
          items.map((item) => (
            <div
              key={item.id}
              onClick={onSelect ? () => onSelect(item.id) : undefined}
              title={onSelect ? 'Click to edit this section' : undefined}
              style={{
                cursor: onSelect ? 'pointer' : undefined,
                outline: selectedId === item.id ? '2px solid #4f46e5' : '2px solid transparent',
                outlineOffset: -2,
              }}
            >
              {renderSection(item)}
            </div>
          ))
        ))}
        {items.some((x) => x.type === 'footer' && (x.content as Record<string, unknown>)?.showBackToTop !== false) ? (
          <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '0 18px 14px' }}>
            <button type="button" aria-label="Back to top" title="Back to top" onClick={() => scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })} style={{ width: 44, height: 44, borderRadius: 9999, border: 'none', background: primary, color: '#fff', fontSize: 20, cursor: 'pointer', boxShadow: '0 8px 20px rgba(15,23,42,0.25)' }}>↑</button>
          </div>
        ) : null}
        {/* accent available for future blocks; referenced so theme edits are visible in lint */}
        <span hidden style={{ color: accent }} />
      </div>
    </div>
  );
}

// v7.1: memoized — the editor now passes stable (useMemo) props, so
// unrelated editor state changes no longer re-render the whole preview.
export const LivePreviewDraft = memo(LivePreviewDraftInner);
