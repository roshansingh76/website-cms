import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/prisma';
import { requireWebsiteAccess, ActionError } from '@/lib/guards';
import { buildSnapshot, type Snapshot, type SnapshotPage, type SnapshotSection } from '@/lib/snapshot';
import { resolveDeep, tr, isRtlLanguage, languageLabel } from '@/lib/i18n';
import { containerStyle, normalizeEmbedUrl, socialHref, socialNetwork, shareUrls, resolveSectionBackground, readingMinutes, makeETag, stripHtml, normalizeMenuUrl, isExternalHref, SECTION_ANCHOR_IDS, sectionPaddingY, sectionIcon, starRating } from '@/lib/layout';
import { contrastRatio, readableTextOn } from '@/lib/contrast';
import { parsePositiveSafeInteger } from '@/lib/ids';

/**
 * GET /api/preview?websiteId=&pageId=&token=&lang=
 *
 * Renders a DRAFT page as plain HTML for the editor's live-preview iframe
 * (src/components/editor/LivePreview.tsx) and for shared preview links.
 * Access: a valid, unexpired preview token for the website (F14.5), or a
 * signed-in user with VIEW access to the site's pages (the editor).
 * This is a CMS-side preview renderer only — the published site itself is
 * served by the headless API (/api/v1) on the client's own domain.
 */

const esc = (v: unknown) =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Rich text fields from the seed schemas: allow a small tag set, strip the rest. */
function richText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/\son\w+="[^"]*"/gi, '')
    .replace(/\son\w+='[^']*'/gi, '')
    .replace(/javascript:/gi, '');
}

function mediaUrl(snap: Snapshot, ref: unknown): string {
  if (typeof ref !== 'string' || !ref) return '';
  if (/^https?:\/\//.test(ref)) return ref;
  return snap.media[ref]?.url ?? '';
}

function img(snap: Snapshot, ref: unknown, lang: string, alt = '', style = '', eager = false): string {
  const url = mediaUrl(snap, ref);
  if (!url) return '';
  const m = snap.media[String(ref)];
  const mediaAlt = m ? tr(m.alt, lang, snap.website.defaultLanguage) : '';
  // v6.0: explicit width/height (no layout shift), async decoding, and
  // eager + fetchpriority="high" only for above-the-fold hero images.
  const dims = m?.width && m?.height ? ` width="${m.width}" height="${m.height}"` : '';
  const prio = eager ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"';
  return `<img src="${esc(url)}" alt="${esc(mediaAlt || alt)}"${dims} ${prio} decoding="async" onerror="this.style.display='none'" style="max-width:100%;height:auto;border-radius:12px;display:block;${style}">`;
}

function btn(b: { label?: string; href?: string } | undefined, secondary = false, resolve?: (href: string) => string): string {
  if (!b?.label) return '';
  const style = secondary
    ? 'display:inline-block;border:2px solid var(--primary);color:var(--primary);padding:9px 18px;border-radius:var(--radius);font-weight:600;text-decoration:none'
    : 'display:inline-block;background:var(--primary);color:#fff;padding:10px 20px;border-radius:var(--radius);font-weight:600;text-decoration:none';
  // v6.1: button hrefs go through the same resolver as menu links, so
  // "/contact", "/blog/<slug>", "#about" and bare domains all work in
  // preview instead of navigating to a dead path on the CMS origin.
  const href = resolve ? resolve(String(b.href ?? '')) : (normalizeMenuUrl(b.href) ?? '#');
  const ext = isExternalHref(href) ? ' target="_blank" rel="noreferrer"' : '';
  return `<a href="${esc(href)}"${ext} style="${style}">${esc(b.label)}</a>`;
}

function renderSection(snap: Snapshot, section: SnapshotSection, lang: string, base = '', aliasId = ''): string {
  const d = snap.website.defaultLanguage;
  const c = resolveDeep(section.content, lang, d, snap.website.languages) as Record<string, unknown>;
  // v5.0: a too-light secondary is unreadable as heading text on white.
  const headingHex = snap.theme?.secondaryColor ?? '#1e40af';
  const baseHeadingColor = contrastRatio(headingHex, '#ffffff') >= 2.5 ? headingHex : '#0f172a';
  // v5.0 section background (preset token or custom hex) + automatic
  // readable text, overridable via content.textColor ('light'|'dark').
  const secBg = resolveSectionBackground(c.backgroundColor, snap.theme);
  const forcedText = c.textColor === 'light' ? '#ffffff' : c.textColor === 'dark' ? '#0f172a' : null;
  // v7.0 design options (content.* extras from the editor Design block)
  const padY = sectionPaddingY(c.paddingY);
  const animCls = typeof c.animation === 'string' && c.animation ? ` cms-anim-${c.animation}` : '';
  const hideCls = `${c.hideOnMobile ? ' cms-hide-m' : ''}${c.hideOnDesktop ? ' cms-hide-d' : ''}`;
  const radiusMap: Record<string, string> = { sm: '8px', md: '16px', lg: '24px', full: '9999px' };
  const secRadius = radiusMap[String(c.borderRadius ?? '')] ?? '';
  const bgImgUrl = c.backgroundImage ? mediaUrl(snap, c.backgroundImage) : '';
  const overlayOp = Math.min(80, Math.max(0, Number(c.bgOverlay) || 0));
  const darkBg = Boolean(bgImgUrl && overlayOp >= 40);
  const headingColor = forcedText ?? (darkBg ? '#ffffff' : secBg.hex ? readableTextOn(secBg.hex) : baseHeadingColor);
  const bodyColor = forcedText === '#ffffff' || (!forcedText && darkBg) || (!forcedText && secBg.hex && readableTextOn(secBg.hex) === '#FFFFFF') ? '#e2e8f0' : '#334155';
  const bgLayer = bgImgUrl ? `<div style="position:absolute;inset:0;background-image:url('${esc(bgImgUrl)}');background-size:cover;background-position:center"></div>${overlayOp ? `<div style="position:absolute;inset:0;background:rgba(15,23,42,${overlayOp / 100})"></div>` : ''}` : '';
  const divider = c.divider === 'wave' ? '<svg aria-hidden="true" viewBox="0 0 1440 70" preserveAspectRatio="none" style="position:absolute;left:0;right:0;bottom:-1px;width:100%;height:48px;display:block"><path d="M0,40 C240,80 480,0 720,30 C960,60 1200,10 1440,40 L1440,70 L0,70 Z" fill="rgba(255,255,255,0.85)"/></svg>' : '';
  const customCssText = typeof c.customCss === 'string' ? c.customCss.replace(/<\/style/gi, '').replace(/@import[^;]+;/gi, '') : '';
  const customCssStyle = customCssText.trim() ? `<style>#section-${section.id}{${customCssText}}</style>` : '';
  const heading = (v: unknown, size = 30) =>
    v ? `<h2 style="font-family:var(--heading);font-size:${size}px;line-height:1.2;margin:0 0 12px;color:${headingColor}">${esc(v)}</h2>` : '';
  const para = (v: unknown) => (v ? `<div style="color:${bodyColor};line-height:1.65;margin:0 0 14px">${richText(String(v))}</div>` : '');
  // v5.0 container: content.width wins, else Theme.layoutWidth.
  const box = containerStyle(c.width, snap.theme?.layoutWidth);
  const boxStyle = `max-width:${typeof box.maxWidth === 'number' ? `${box.maxWidth}px` : '100%'};margin:0 auto;padding:${box.padding}`;
  const wrap = (inner: string) =>
    `${customCssStyle}<section id="section-${section.id}" class="cms-sec${animCls}${hideCls}" style="position:relative;overflow:hidden;padding:${padY} 0;border-radius:${secRadius};${secBg.css ? `background:${secBg.css};` : ''}">${bgLayer}<div${aliasId ? ` id="${esc(aliasId)}"` : ''} style="${boxStyle};position:relative">${inner}</div>${divider}</section>`;

  /** v5.0 language switcher: reloads this preview in the chosen language. */
  const langSwitcher = (() => {
    if (c.showLanguageSwitcher === false || snap.website.languages.length <= 1) return '';
    const opts = snap.website.languages
      .map((l) => `<option value="${esc(l)}"${l === lang ? ' selected' : ''}>${esc(languageLabel(l))}</option>`)
      .join('');
    return `<select aria-label="Language" onchange="var u=new URL(location.href);u.searchParams.set('lang',this.value);location.href=u.toString()" style="height:34px;border-radius:8px;border:1px solid #cbd5e1;padding:0 8px;font-size:13px;font-weight:600;background:#fff;color:#0f172a">${opts}</select>`;
  })();
  // v6.1: EVERY menu link type resolves to a working preview target —
  // PAGE → ?pageId=, POST → ?post=<slug>, SECTION → page + #section-<id>,
  // CATEGORY → blog page filtered via ?category=<id>, URL → normalized
  // (bare domains gain https://, javascript: is blocked). Dropdown
  // children render too (hover dropdown on desktop, stacked on mobile,
  // indented list in the footer) instead of being dropped silently.
  const blogTarget = (() => {
    for (const pg of snap.pages) {
      const sec = pg.sections.find((x) => x.type === 'blog-listing');
      if (sec) return { pageId: pg.id, sectionId: sec.id };
    }
    return null;
  })();
  const withCategory = (url: string, catId: number): string =>
    /[?&]category=\d+/.test(url) ? url.replace(/([?&]category=)\d+/, `$1${catId}`) : `${url}&category=${catId}`;
  const resolveHref = (raw: string): string => {
    const href = String(raw ?? '').trim();
    if (!href || href === '#') return '#';
    if (/^(mailto:|tel:)/i.test(href)) return href;
    if (href.startsWith('#')) return href; // section alias/#section-<id> anchors now exist
    if (/^https?:\/\//i.test(href)) return href;
    const path = href.replace(/^\/+/, '').replace(/\/+$/, '');
    const seg = path.split('/');
    if (!path) {
      const home = snap.pages.find((p) => p.isHome) ?? snap.pages[0];
      return home ? `${base}&pageId=${home.id}` : '#';
    }
    if (seg[0] === 'blog' && seg[1] && seg[1] !== 'category') {
      const slug = decodeURIComponent(seg[1]);
      const post = snap.posts.find((p) => tr(p.slug, lang, d) === slug || tr(p.slug, d, d) === slug);
      if (post) return `${base}&post=${encodeURIComponent(tr(post.slug, lang, d))}`;
    }
    const catSlug = seg[0] === 'blog' && seg[1] === 'category' ? seg[2] : seg[0] === 'category' ? seg[1] : null;
    if (catSlug && blogTarget) {
      const dec = decodeURIComponent(catSlug);
      const cat = snap.categories.find((c) => tr(c.slug, lang, d) === dec || tr(c.slug, d, d) === dec);
      if (cat) return withCategory(`${base}&pageId=${blogTarget.pageId}`, cat.id) + `#section-${blogTarget.sectionId}`;
    }
    if (seg[0] === 'blog' && !seg[1] && blogTarget) return `${base}&pageId=${blogTarget.pageId}#section-${blogTarget.sectionId}`;
    let page = snap.pages.find((p) => { const sl = tr(p.slug, lang, d); return sl && sl.replace(/^\/+|\/+$/g, '') === path; });
    if (!page) page = snap.pages.find((p) => { const sl = tr(p.slug, d, d); return sl && sl.replace(/^\/+|\/+$/g, '') === path; });
    if (page) return `${base}&pageId=${page.id}`;
    const aliasType = Object.entries(SECTION_ANCHOR_IDS).find(([, a]) => a === seg[0])?.[0];
    if (aliasType) {
      const pg = snap.pages.find((p) => p.sections.some((s) => s.type === aliasType));
      const sec = pg?.sections.find((s) => s.type === aliasType);
      if (pg && sec) return `${base}&pageId=${pg.id}#section-${sec.id}`;
    }
    return normalizeMenuUrl(href) ?? '#';
  };
  const menuItemHref = (i: Snapshot['menus']['header'][number]): string => {
    if (i.linkType === 'PAGE' && i.targetId != null) return `${base}&pageId=${i.targetId}`;
    if (i.linkType === 'POST' && i.targetId != null) {
      const post = snap.posts.find((p) => p.id === i.targetId);
      return post ? `${base}&post=${encodeURIComponent(tr(post.slug, lang, d))}` : '#';
    }
    if (i.linkType === 'SECTION' && i.targetId != null) {
      const pg = snap.pages.find((p) => p.sections.some((s) => s.id === i.targetId));
      return pg ? `${base}&pageId=${pg.id}#section-${i.targetId}` : '#';
    }
    if (i.linkType === 'CATEGORY' && i.targetId != null && blogTarget) {
      // Category param must come BEFORE the #fragment to be a query param.
      return withCategory(`${base}&pageId=${blogTarget.pageId}`, i.targetId) + `#section-${blogTarget.sectionId}`;
    }
    if (i.url) return resolveHref(i.url);
    return '#';
  };
  const menuLinkTag = (i: Snapshot['menus']['header'][number]): string => {
    const href = menuItemHref(i);
    const ext = i.openInNewTab || isExternalHref(href) ? ' target="_blank" rel="noreferrer"' : '';
    return `<a href="${esc(href)}"${ext} style="color:inherit;text-decoration:none;font-weight:500">${esc(tr(i.label, lang, d))}</a>`;
  };
  const descendantsOf = (items: Snapshot['menus']['header'], parentId: number): Snapshot['menus']['header'] =>
    items.filter((c) => c.parentItemId === parentId).sort((a, b) => a.order - b.order)
      .flatMap((k) => [k, ...descendantsOf(items, k.id)]);
  const menuLinks = (items: Snapshot['menus']['header'], mode: 'header' | 'footer' = 'header') =>
    items
      .filter((i) => !i.parentItemId)
      .sort((a, b) => a.order - b.order)
      .map((i) => {
        const desc = descendantsOf(items, i.id);
        if (!desc.length) return menuLinkTag(i);
        if (mode === 'footer') {
          return `<span>${menuLinkTag(i)}${desc.map((c) => `<span style="display:block;margin:6px 0 0 14px">${menuLinkTag(c)}</span>`).join('')}</span>`;
        }
        return `<span class="cms-hasdrop" style="position:relative;display:inline-block">${menuLinkTag(i)}<span class="cms-dropmenu" style="position:absolute;top:100%;left:0;display:none;flex-direction:column;gap:2px;background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:8px;min-width:190px;z-index:60;box-shadow:0 12px 32px rgba(15,23,42,0.16);color:#0f172a">${desc.map((c) => `<span style="display:block;padding:4px 6px">${menuLinkTag(c)}</span>`).join('')}</span></span>`;
      })
      .join('');

  switch (section.type) {
    case 'header':
      {
        // REDESIGN v3.6: show the uploaded website logo (light preferred,
        // snapshot.media holds the file URL); text name when no logo is set.
        // v5.0: menu L/R/center (content.menuPosition / Theme.headerLayout),
        // sticky header, mobile menu (<details>, no JS), language switcher.
        const logoId = snap.website.logoLightId ?? snap.website.logoDarkId;
        const logoUrl = logoId != null ? (snap.media[String(logoId)]?.url ?? '') : '';
        const brand = logoUrl
          ? `<img src="${esc(logoUrl)}" alt="${esc(snap.website.name)}" style="height:40px;width:auto;max-width:260px;object-fit:contain;display:block" onerror="this.style.display='none'">`
          : `<b style="font-family:var(--heading);font-size:19px;color:${headingColor}">${esc(snap.website.name)}</b>`;
        const menuPosRaw = typeof c.menuPosition === 'string' ? c.menuPosition : '';
        const menuPos = menuPosRaw === 'left' || menuPosRaw === 'center' || menuPosRaw === 'right'
          ? menuPosRaw
          : section.variant === 'centered' || snap.theme?.headerLayout === 'centered'
            ? 'center'
            : snap.theme?.headerLayout === 'logo-right'
              ? 'left'
              : 'right';
        const sticky = c.sticky === false ? false : c.sticky === true ? true : snap.theme?.headerSticky !== false;
        const stickyStyle = sticky ? 'position:sticky;top:0;z-index:30;box-shadow:0 1px 8px rgba(15,23,42,0.06);' : '';
        const annBar = c.announcementText ? `<div style="background:var(--primary);color:#fff;text-align:center;padding:8px 16px;font-size:13px;font-weight:600">${esc(String(c.announcementText))}${c.announcementHref ? ` <a href="${esc(resolveHref(String(c.announcementHref)))}" style="color:#fff;text-decoration:underline">${esc(String(c.announcementLinkLabel ?? 'Learn more'))}</a>` : ''}</div>` : '';
        const navInner = `${menuLinks(snap.menus.header)}${langSwitcher}${btn(c.cta as never, false, resolveHref)}`;
        const mobileNav = `<details class="cms-mnav"><summary class="cms-burger" aria-label="Menu">&#9776;</summary><div style="display:flex;flex-direction:column;gap:6px;align-items:flex-start;padding:12px 0 4px"><span style="display:flex;gap:18px;flex-wrap:wrap;align-items:center">${menuLinks(snap.menus.header)}</span>${langSwitcher}${btn(c.cta as never, false, resolveHref)}</div></details>`;
        if (menuPos === 'center') {
          return `${annBar}<header style="padding:14px 0;border-bottom:1px solid #e2e8f0;background:#fff;${stickyStyle}"><div style="${boxStyle};display:flex;flex-direction:column;align-items:center;gap:12px">${brand}<nav class="cms-nav" style="display:flex;gap:18px;align-items:center;flex-wrap:wrap;justify-content:center">${navInner}</nav>${mobileNav}</div></header>`;
        }
        const dirStyle = menuPos === 'left' ? 'flex-direction:row-reverse;' : '';
        return `${annBar}<header style="padding:14px 0;border-bottom:1px solid #e2e8f0;background:${section.variant === 'transparent' ? 'transparent' : '#fff'};${stickyStyle}"><div style="${boxStyle}"><div style="display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;align-items:center;${dirStyle}">${brand}<nav class="cms-nav" style="display:flex;gap:18px;align-items:center;flex-wrap:wrap">${navInner}</nav>${mobileNav}</div></div></header>`;
      }
    case 'hero':
      {
        // v5.0: image side — variants image-left|image-right|background or
        // content.mediaSide; content.width 'full' = edge-to-edge split.
        const alignRaw = typeof c.align === 'string' ? c.align : '';
        const mediaSideRaw = typeof c.mediaSide === 'string' ? c.mediaSide : '';
        const mediaSide = mediaSideRaw === 'left' || mediaSideRaw === 'right' || mediaSideRaw === 'background' || mediaSideRaw === 'top'
          ? mediaSideRaw
          : section.variant === 'image-left'
            ? 'left'
            : section.variant === 'image-right' || section.variant === 'split'
              ? 'right'
              : section.variant === 'background'
                ? 'background'
                : 'top';
        const align = alignRaw === 'left' || alignRaw === 'right' || alignRaw === 'center'
          ? alignRaw
          : mediaSide === 'left' || mediaSide === 'right' || section.variant === 'split'
            ? 'left'
            : 'center';
        const justify = align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center';
        const imgMargin = align === 'center' ? '24px auto 0' : '24px 0 0';
        const buttons = `<div style="display:flex;gap:12px;flex-wrap:wrap;justify-content:${justify}">${btn(c.primaryButton as never, false, resolveHref)}${btn(c.secondaryButton as never, true, resolveHref)}</div>`;
        const stats = ((c.stats as Array<Record<string, unknown>>) ?? []).filter((x) => x && (x.value != null || x.label));
        const statsHtml = stats.length ? `<div style="display:flex;gap:32px;flex-wrap:wrap;justify-content:${justify};margin-top:28px">${stats.map((x) => `<div><div style="font-family:var(--heading);font-size:30px;font-weight:800;color:${headingColor}"><span data-count="${esc(String(x.value ?? ''))}">${esc(String(x.value ?? ''))}</span></div><div style="color:${bodyColor};font-size:13px">${esc(String(x.label ?? ''))}</div></div>`).join('')}</div>` : '';
        const badge = c.badge ? `<div style="margin-bottom:14px"><span style="display:inline-block;background:var(--primary);color:#fff;border-radius:9999px;padding:4px 12px;font-size:13px;font-weight:700">${esc(c.badge)}</span></div>` : '';
        const textBlock = (onDark = false) => `<div style="text-align:${align}">${badge}${onDark && c.heading ? `<h1 style="font-family:var(--heading);font-size:40px;line-height:1.15;margin:0 0 12px;color:#fff">${esc(c.heading)}</h1>` : heading(c.heading, 40)}${onDark && c.subheading ? `<div style="color:#e2e8f0;line-height:1.65;margin:0 0 14px;font-size:17px">${esc(c.subheading)}</div>` : para(c.subheading)}${buttons}${statsHtml}</div>`;
        if (section.variant === 'video') {
          // v7.0: full-bleed background VIDEO hero (direct mp4/webm file);
          // the section image becomes the poster/fallback.
          const videoUrl = String(c.videoUrl ?? '').trim();
          const poster = mediaUrl(snap, c.image);
          const media = videoUrl && /\.(mp4|webm)(\?.*)?$/i.test(videoUrl)
            ? `<video autoplay muted loop playsinline poster="${esc(poster)}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover"><source src="${esc(videoUrl)}" type="video/${videoUrl.includes('webm') ? 'webm' : 'mp4'}"></video>`
            : poster ? `<img src="${esc(poster)}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover" onerror="this.style.display='none'">` : '';
          return `<section style="position:relative;padding:0;overflow:hidden;min-height:520px;display:flex;align-items:center">${media}<div style="position:absolute;inset:0;background:linear-gradient(rgba(15,23,42,0.55),rgba(15,23,42,0.55))"></div><div style="position:relative;width:100%;padding:96px 24px"><div style="max-width:760px;margin:${align === 'center' ? '0 auto' : '0'}">${textBlock(true)}</div></div></section>`;
        }
        if (mediaSide === 'background') {
          const bgUrl = mediaUrl(snap, c.image);
          const overlay = bgUrl ? 'linear-gradient(rgba(15,23,42,0.62),rgba(15,23,42,0.62))' : 'var(--secondary)';
          const bgImg = bgUrl ? `<img ${c.parallax ? 'class="cms-parallax" ' : ''}src="${esc(bgUrl)}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;${c.parallax ? 'transform:scale(1.15);will-change:transform;' : ''}" onerror="this.style.display='none'">` : '';

          const innerMargin = align === 'center' ? '0 auto' : align === 'right' ? '0 0 0 auto' : '0';
          return `<section style="position:relative;padding:0;overflow:hidden">${bgImg}<div style="position:absolute;inset:0;background:${overlay}"></div><div style="position:relative;max-width:${box.widthMode === 'full' ? '100%' : box.maxWidth}px;margin:0 auto;padding:96px 24px"><div style="max-width:760px;margin:${innerMargin}">${textBlock(true)}</div></div></section>`;
        }
        if (mediaSide === 'left' || mediaSide === 'right') {
          if (box.widthMode === 'full') {
            const sideImage = img(snap, c.image, lang, '', 'width:100%;height:100%;min-height:320px;object-fit:cover;border-radius:0', true);
            if (sideImage) {
              const textCell = `<div style="display:flex;align-items:center"><div style="padding:56px clamp(20px,4vw,64px);width:100%">${textBlock()}</div></div>`;
              const imgCell = `<div style="display:flex">${sideImage}</div>`;
              return `<section style="padding:0"><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr));align-items:stretch">${mediaSide === 'left' ? imgCell : textCell}${mediaSide === 'left' ? textCell : imgCell}</div></section>`;
            }
            return wrap(textBlock());
          }
          const sideImage = img(snap, c.image, lang, '', 'width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:16px', true);
          if (sideImage) {
            const grid = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr));gap:32px;align-items:center';
            return wrap(`<div style="${grid}">${mediaSide === 'left' ? `<div>${sideImage}</div>${textBlock()}` : `${textBlock()}<div>${sideImage}</div>`}</div>`);
          }
          return wrap(textBlock());
        }
        const heroImage = img(snap, c.image, lang, '', `width:100%;max-width:${box.widthMode === 'full' ? '100%' : '720px'};aspect-ratio:16/9;object-fit:cover;margin:${imgMargin};border-radius:16px`, true);
        if (section.variant === 'minimal') {
          return wrap(`<div style="text-align:${align};max-width:760px;margin:${align === 'center' ? '0 auto' : '0'}">${heading(c.heading, 34)}${para(c.subheading)}${buttons}${heroImage}</div>`);
        }
        return wrap(`<div style="text-align:${align}">${badge}${heading(c.heading, 40)}${para(c.subheading)}${buttons}${heroImage}</div>`);
      }
    case 'about': {
      // v5.0: two-column with image (reverse = image first), cropped 4:3 —
      // previously stacked with a natural-size photo.
      const aboutImg = img(snap, c.image, lang, '', 'width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:16px');
      const textBlock = `${heading(c.heading)}${para(c.body)}`;
      if (!aboutImg) return wrap(textBlock);
      const grid = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr));gap:32px;align-items:center';
      return wrap(`<div style="${grid}">${section.variant === 'reverse' ? `<div>${aboutImg}</div><div>${textBlock}</div>` : `<div>${textBlock}</div><div>${aboutImg}</div>`}</div>`);
    }
    case 'services': {
      // v5.0 parity with the draft preview: grid/list/cards variants,
      // cropped uniform images, wrapping titles, bottom-aligned buttons.
      const items = (c.items as Array<Record<string, unknown>>) ?? [];
      if (section.variant === 'list') {
        return wrap(`${heading(c.heading)}${para(c.intro)}<div style="display:flex;flex-direction:column;gap:14px">${items.map((it) => `<div style="display:flex;gap:18px;align-items:flex-start;border:1px solid #e2e8f0;border-radius:12px;padding:16px">${img(snap, it.image, lang, String(it.title ?? ''), 'width:120px;height:90px;object-fit:cover;border-radius:8px')}<div style="flex:1">${sectionIcon(it.icon) ? `<span style="display:block;font-size:26px;margin-bottom:8px">${esc(sectionIcon(it.icon))}</span>` : ''}<b style="display:block;font-family:var(--heading);overflow-wrap:anywhere">${esc(it.title)}</b><p style="color:#475569;line-height:1.55;margin:4px 0 8px">${esc(it.description)}</p>${btn(it.link as never, false, resolveHref)}</div></div>`).join('')}</div>`);
      }
      const cards = section.variant === 'cards';
      return wrap(`${heading(c.heading)}${para(c.intro)}<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:16px">${items.map((it) => `<div style="border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;display:flex;flex-direction:column;${cards ? '' : 'padding:18px'}">${img(snap, it.image, lang, String(it.title ?? ''), cards ? 'width:100%;height:160px;object-fit:cover;border-radius:0' : 'width:100%;height:150px;object-fit:cover;border-radius:8px')}<div style="padding:${cards ? '14px 18px 18px' : '10px 0 0'};display:flex;flex-direction:column;flex:1">${sectionIcon(it.icon) ? `<span style="display:block;font-size:26px;margin-bottom:8px">${esc(sectionIcon(it.icon))}</span>` : ''}<b style="display:block;font-family:var(--heading);margin-bottom:4px;overflow-wrap:anywhere">${esc(it.title)}</b><p style="color:#475569;line-height:1.55">${esc(it.description)}</p><div style="margin-top:auto;padding-top:8px">${btn(it.link as never, false, resolveHref)}</div></div></div>`).join('')}</div>`);
    }
    case 'gallery': {
      const images = (c.images as Array<Record<string, unknown>>) ?? [];
      if (section.variant === 'carousel') {
        return wrap(`${heading(c.heading)}<div style="display:flex;gap:14px;overflow-x:auto;padding-bottom:8px">${images.map((im) => `<figure style="margin:0;flex-shrink:0;width:300px">${img(snap, im.image, lang, String(im.caption ?? ''), 'width:300px;height:210px;object-fit:cover')}${im.caption ? `<figcaption style="color:#64748b;font-size:13px;margin-top:6px">${esc(im.caption)}</figcaption>` : ''}</figure>`).join('')}</div>`);
      }
      return wrap(`${heading(c.heading)}<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr));gap:14px">${images.map((im) => `<figure style="margin:0">${img(snap, im.image, lang, String(im.caption ?? ''), 'width:100%;height:180px;object-fit:cover')}${im.caption ? `<figcaption style="color:#64748b;font-size:13px;margin-top:6px">${esc(im.caption)}</figcaption>` : ''}</figure>`).join('')}</div>`);
    }
    case 'testimonials': {
      const items = (c.items as Array<Record<string, unknown>>) ?? [];
      // v5.0: strip one layer of surrounding quotes (draft preview did;
      // the published preview doubled them — screenshot bug).
      const cleanQuote = (v: unknown) => String(v ?? '').trim().replace(/^["“”'‘’\s]+/, '').replace(/["“”'‘’\s]+$/, '');
      if (section.variant === 'list') {
        return wrap(`${heading(c.heading)}<div style="display:flex;flex-direction:column;gap:14px">${items.map((it) => `<blockquote style="margin:0;border-radius:12px;padding:20px;background:#f8fafc;border-left:4px solid var(--primary)">${starRating(it.rating) ? `<div style="color:#f59e0b;font-size:18px;letter-spacing:2px;margin-bottom:8px">${esc(starRating(it.rating))}</div>` : ''}<p style="font-size:17px;line-height:1.6;margin:0 0 12px">&ldquo;${esc(cleanQuote(it.quote))}&rdquo;</p><b>${esc(it.name)}</b>${it.role ? `<span style="color:#64748b"> · ${esc(it.role)}</span>` : ''}</blockquote>`).join('')}</div>`);
      }
      return wrap(`${heading(c.heading)}<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr));gap:16px">${items.map((it) => `<blockquote style="margin:0;border:1px solid #e2e8f0;border-radius:12px;padding:20px;background:#f8fafc">${starRating(it.rating) ? `<div style="color:#f59e0b;font-size:18px;letter-spacing:2px;margin-bottom:8px">${esc(starRating(it.rating))}</div>` : ''}<p style="font-size:17px;line-height:1.6;margin:0 0 12px">&ldquo;${esc(cleanQuote(it.quote))}&rdquo;</p><b>${esc(it.name)}</b>${it.role ? `<div style="color:#64748b;font-size:13px">${esc(it.role)}</div>` : ''}</blockquote>`).join('')}</div>`);
    }
    case 'team': {
      const members = (c.members as Array<Record<string, unknown>>) ?? [];
      if (section.variant === 'list') {
        return wrap(`${heading(c.heading)}<div style="display:flex;flex-direction:column;gap:18px">${members.map((m) => `<div style="display:flex;gap:18px;align-items:flex-start">${img(snap, m.photo, lang, String(m.name ?? ''), 'width:96px;height:96px;object-fit:cover;border-radius:9999px')}<div><b style="font-family:var(--heading)">${esc(m.name)}</b><div style="color:var(--primary);font-size:13px;font-weight:600">${esc(m.role)}</div><p style="color:#475569;line-height:1.55;margin:4px 0 0">${esc(m.bio)}</p></div></div>`).join('')}</div>`);
      }
      return wrap(`${heading(c.heading)}<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr));gap:16px">${members.map((m) => `<div style="text-align:center">${img(snap, m.photo, lang, String(m.name ?? ''), 'width:100%;height:220px;object-fit:cover;border-radius:12px')}<b style="display:block;margin-top:8px;font-family:var(--heading)">${esc(m.name)}</b><div style="color:var(--primary);font-size:13px;font-weight:600">${esc(m.role)}</div><p style="color:#475569;line-height:1.55">${esc(m.bio)}</p></div>`).join('')}</div>`);
    }
    case 'faq': {
      const items = (c.items as Array<Record<string, unknown>>) ?? [];
      // v5.0: first answer open by default; two-column variant honoured.
      const detailsHtml = items.map((it, i) => `<details${i === 0 ? ' open' : ''} style="border:1px solid #e2e8f0;border-radius:8px;padding:10px 12px;margin-bottom:8px"><summary style="font-weight:600;cursor:pointer">${esc(it.question)}</summary><div style="margin-top:8px;color:#334155;line-height:1.6">${richText(String(it.answer ?? ''))}</div></details>`).join('');
      return wrap(`${heading(c.heading)}${section.variant === 'two-column' ? `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(380px,100%),1fr));gap:16px">${detailsHtml}</div>` : detailsHtml}`);
    }
    case 'cta':
      if (section.variant === 'banner') {
        return `<section style="background:var(--primary);padding:52px 0"><div style="max-width:860px;margin:0 auto;padding:0 24px;text-align:center;color:#fff">${c.heading ? `<h2 style="font-family:var(--heading);font-size:32px;line-height:1.2;margin:0 0 12px;color:#fff">${esc(c.heading)}</h2>` : ''}${c.body ? `<div style="line-height:1.65;margin:0 0 16px;color:#e0e7ff">${richText(String(c.body))}</div>` : ''}${btn(c.button as never, false, resolveHref)}</div></section>`;
      }
      return wrap(`<div style="text-align:center;max-width:720px;margin:0 auto">${heading(c.heading)}${para(c.body)}${btn(c.button as never, false, resolveHref)}</div>`);
    case 'contact': {
      // v5.0: renders the REAL selected form (all field types incl.
      // honeypot + file upload) posting to /api/preview/form — same
      // validation/rate-limit/inbox as the published headless form endpoint.
      const locs = snap.locations.filter((l) => !(c.locationIds as unknown[])?.length || (c.locationIds as unknown[]).map(String).includes(String(l.id)));
      const wantedFormId = c.formId ? String(c.formId) : '';
      const form = wantedFormId ? snap.forms.find((f) => String(f.id) === wantedFormId) : snap.forms[0];
      const fieldStyle = 'width:100%;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:var(--radius);padding:10px 12px;font-size:15px;background:#fff;color:#0f172a';
      const renderField = (f: Record<string, unknown>) => {
        const fid = String(f.id ?? '');
        const flabel = esc(tr(f.label, lang, d) || fid);
        const ph = esc(tr(f.placeholder, lang, d));
        const req = f.required ? ' required' : '';
        const reqMark = f.required ? ' *' : '';
        let control = '';
        const t = String(f.type ?? 'text');
        if (t === 'textarea') control = `<textarea id="f-${esc(fid)}" name="${esc(fid)}"${req} placeholder="${ph}" rows="4" style="${fieldStyle}"></textarea>`;
        else if (t === 'select') control = `<select id="f-${esc(fid)}" name="${esc(fid)}"${req} style="${fieldStyle}"><option value="">${ph || '—'}</option>${((f.options as Array<Record<string, unknown>>) ?? []).map((o) => `<option value="${esc(o.value)}">${esc(tr(o.label, lang, d))}</option>`).join('')}</select>`;
        else if (t === 'radio' || t === 'checkbox') {
          const opts = (f.options as Array<Record<string, unknown>>) ?? [];
          control = opts.length
            ? `<div style="display:flex;flex-direction:column;gap:6px">${opts.map((o) => `<label style="display:flex;gap:8px;align-items:center;font-size:14px;color:#334155"><input type="${t}" name="${esc(fid)}" value="${esc(o.value)}"${req}> ${esc(tr(o.label, lang, d))}</label>`).join('')}</div>`
            : `<input type="${t}" name="${esc(fid)}" value="yes"${req}>`;
        } else if (t === 'file') control = `<input id="f-${esc(fid)}" type="file" name="${esc(fid)}"${req} style="${fieldStyle}">`;
        else if (t === 'date') control = `<input id="f-${esc(fid)}" type="date" name="${esc(fid)}"${req} style="${fieldStyle}">`;
        else if (t === 'number') control = `<input id="f-${esc(fid)}" type="number" name="${esc(fid)}"${req} placeholder="${ph}" style="${fieldStyle}">`;
        else if (t === 'phone') control = `<input id="f-${esc(fid)}" type="tel" name="${esc(fid)}"${req} placeholder="${ph}" style="${fieldStyle}">`;
        else if (t === 'email') control = `<input id="f-${esc(fid)}" type="email" name="${esc(fid)}"${req} placeholder="${ph}" style="${fieldStyle}">`;
        else control = `<input id="f-${esc(fid)}" type="text" name="${esc(fid)}"${req} placeholder="${ph}" style="${fieldStyle}">`;
        return `<label style="display:block;margin-bottom:14px"><span style="display:block;font-weight:600;font-size:14px;margin-bottom:6px">${flabel}${reqMark}</span>${control}</label>`;
      };
      const formHtml = !form
        ? `<p style="color:#64748b;border:1.5px dashed #cbd5e1;border-radius:12px;padding:16px">No form selected yet — create one in the Forms module, then pick it in this section.</p>`
        : (() => {
            const fields = ((form.fields as Array<Record<string, unknown>>) ?? []);
            const hasFile = fields.some((f) => f.type === 'file');
            return `<form method="post" action="/api/preview/form${esc(base)}&amp;formId=${form.id}"${hasFile ? ' enctype="multipart/form-data"' : ''} style="border:1px solid #e2e8f0;border-radius:12px;padding:20px;background:#fff"><input type="text" name="_hp" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px" aria-hidden="true"><input type="hidden" name="_lang" value="${esc(lang)}">${fields.map(renderField).join('')}<button type="submit" style="display:inline-block;background:var(--primary);color:#fff;padding:10px 20px;border-radius:var(--radius);font-weight:600;border:none;font-size:15px;cursor:pointer">Send message</button></form>`;
          })();
      const locsHtml = locs.map((l) => `<div style="border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin-bottom:12px"><b>${esc(tr(l.name, lang, d))}</b><div style="color:#334155;line-height:1.6;margin-top:6px">${esc(tr(l.address, lang, d))}</div></div>`).join('');
      const head = `${heading(c.heading)}${para(c.intro)}`;
      if (section.variant === 'split' || section.variant === 'form') {
        return wrap(`${head}<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr));gap:32px;align-items:start"><div>${locsHtml || '<p style="color:#64748b">Add a location in Contact &amp; Locations, or just use the form.</p>'}</div><div>${formHtml}</div></div>`);
      }
      return wrap(`${head}${locsHtml}${formHtml}`);
    }
    case 'blog-listing': {
      const per = Math.min(50, Math.max(1, Number(c.postsPerPage) || 3));
      // v6.1: ?category=<id> (CATEGORY menu links, /blog/category/<slug>
      // buttons) overrides the section's own configured category.
      const catFromUrl = /[?&]category=(\d+)/.exec(base)?.[1];
      const wantedCat = catFromUrl ?? (c.categoryId ? String(c.categoryId) : '');
      const posts = snap.posts.filter((p) => !wantedCat || p.categoryIds.map(String).includes(String(wantedCat))).slice(0, per);
      // REDESIGN v3.7: cards with featured image + date, and a working
      // "Read more" link to the post detail view (?post=<slug> below).
      const fmtDate = (v: string | null) => {
        if (!v) return '';
        const dt = new Date(v);
        return Number.isNaN(dt.getTime()) ? '' : dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
      };
      if (section.variant === 'list') {
        const rows = posts.map((p) => {
          const slug = tr(p.slug, lang, d);
          const href = slug ? `${base}&post=${encodeURIComponent(slug)}` : '#';
          const image = p.featuredImageId != null ? img(snap, String(p.featuredImageId), lang, tr(p.title, lang, d), 'width:160px;height:120px;object-fit:cover;border-radius:8px') : '';
          const date = [fmtDate(p.publishedAt), readingMinutes(tr(p.body, lang, d)) + ' min read'].filter(Boolean).join(' · ');
          return `<article style="display:flex;gap:16px;border:1px solid #e2e8f0;border-radius:12px;padding:16px">${image ? `<div style="flex-shrink:0">${image}</div>` : ''}<div style="flex:1">${date ? `<div style="color:var(--primary);font-size:12px;font-weight:600;margin-bottom:4px">${esc(date)}</div>` : ''}<b style="font-family:var(--heading)">${esc(tr(p.title, lang, d))}</b><p style="color:#475569;line-height:1.55;margin:6px 0 8px">${esc(tr(p.excerpt, lang, d))}</p><a href="${esc(href)}" style="color:var(--primary);font-weight:600;font-size:13px;text-decoration:none">Read more →</a></div></article>`;
        }).join('');
        return wrap(`${heading(c.heading)}<div style="display:flex;flex-direction:column;gap:12px">${rows || '<p style="color:#64748b">No posts yet.</p>'}</div>`);
      }
      const cards = posts.map((p) => {
        const slug = tr(p.slug, lang, d);
        const href = slug ? `${base}&post=${encodeURIComponent(slug)}` : '#';
        const image = p.featuredImageId != null ? img(snap, String(p.featuredImageId), lang, tr(p.title, lang, d), 'width:100%;height:160px;object-fit:cover;border-radius:0') : '';
        const date = [fmtDate(p.publishedAt), readingMinutes(tr(p.body, lang, d)) + ' min read'].filter(Boolean).join(' · ');
        return `<article style="border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">${image}<div style="padding:16px">${date ? `<div style="color:var(--primary);font-size:12px;font-weight:600;margin-bottom:4px">${esc(date)}</div>` : ''}<b style="font-family:var(--heading)">${esc(tr(p.title, lang, d))}</b><p style="color:#475569;line-height:1.55;margin:6px 0 8px">${esc(tr(p.excerpt, lang, d))}</p><a href="${esc(href)}" style="color:var(--primary);font-weight:600;font-size:13px;text-decoration:none">Read more →</a></div></article>`;
      }).join('');
      return wrap(`${heading(c.heading)}<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(250px,100%),1fr));gap:16px">${cards || '<p style="color:#64748b">No posts yet.</p>'}</div>`);
    }
    case 'pricing': {
      // v7.0: plan cards with optional monthly/yearly toggle (data-m/data-y
      // prices are swapped by the page FX script), highlighted plan badge.
      const plans = ((c.plans as Array<Record<string, unknown>>) ?? []).filter((p) => p && p.name);
      const priceHtml = (p: Record<string, unknown>) => {
        const m = String(p.priceMonthly ?? '').trim();
        const y = String(p.priceYearly ?? '').trim();
        return m && y ? `<span data-m="${esc(m)}" data-y="${esc(y)}">${esc(m)}</span>` : esc(m || y || '—');
      };
      const cards = plans.map((p) => {
        const hl = p.highlight === true || String(p.highlight) === 'true';
        return `<div style="border:${hl ? '2px solid var(--primary)' : '1px solid #e2e8f0'};border-radius:16px;padding:28px;display:flex;flex-direction:column;${hl ? 'box-shadow:0 18px 40px rgba(15,23,42,0.12);position:relative' : ''}">${hl ? '<span style="position:absolute;top:-13px;left:50%;transform:translateX(-50%);background:var(--primary);color:#fff;border-radius:9999px;padding:3px 12px;font-size:12px;font-weight:700;white-space:nowrap">Popular</span>' : ''}<b style="font-family:var(--heading);font-size:19px;color:${headingColor}">${esc(p.name)}</b><div style="font-family:var(--heading);font-size:38px;font-weight:800;margin:10px 0 2px;color:${headingColor}">${priceHtml(p)}</div><div style="color:${bodyColor};font-size:13px;margin-bottom:14px">${esc(String(p.period ?? ''))}</div><ul style="list-style:none;padding:0;margin:0 0 20px;display:flex;flex-direction:column;gap:8px;color:${bodyColor};font-size:14px">${((p.features as unknown[]) ?? []).map((f) => `<li>✓ ${esc(f)}</li>`).join('')}</ul><div style="margin-top:auto">${btn(p.cta as never, !hl, resolveHref)}</div></div>`;
      }).join('');
      const hasToggle = plans.some((p) => String(p.priceMonthly ?? '').trim() && String(p.priceYearly ?? '').trim());
      const toggle = hasToggle ? `<label style="display:inline-flex;gap:10px;align-items:center;font-weight:600;color:${headingColor};margin-bottom:22px"><span>Monthly</span><input type="checkbox" class="cms-bill-toggle" style="width:20px;height:20px;accent-color:var(--primary)"><span>Yearly</span></label>` : '';
      return wrap(`${heading(c.heading)}${para(c.subheading ?? c.body)}${toggle ? `<div style="text-align:center">${toggle}</div>` : ''}<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr));gap:20px;align-items:stretch;margin-top:6px">${cards || '<p style="color:#64748b">Add plans in the editor.</p>'}</div>`);
    }
    case 'countdown': {
      // v7.0: live countdown to content.targetDate (ISO). Small inline
      // script ticks once per second; expired dates pin at zero.
      const boxes = ['Days', 'Hours', 'Minutes', 'Seconds'].map((l, i) => `<div style="min-width:74px"><div data-cd="${i}" style="font-family:var(--heading);font-size:36px;font-weight:800;background:var(--primary);color:#fff;border-radius:12px;padding:12px 8px">00</div><div style="font-size:12px;margin-top:6px;color:${bodyColor}">${l}</div></div>`).join('');
      const script = `<script>(function(){var root=document.getElementById('cd-${section.id}');if(!root)return;var target=new Date(root.getAttribute('data-target')).getTime();var cells=root.querySelectorAll('[data-cd]');function tick(){var diff=Math.max(0,target-Date.now());var vals=[Math.floor(diff/864e5),Math.floor(diff/36e5)%24,Math.floor(diff/6e4)%60,Math.floor(diff/1e3)%60];cells.forEach(function(c,i){c.textContent=String(vals[i]).padStart(2,'0');});}tick();setInterval(tick,1000);})();</script>`;
      return wrap(`<div style="text-align:center;max-width:760px;margin:0 auto">${heading(c.heading)}${para(c.body)}<div id="cd-${section.id}" data-target="${esc(String(c.targetDate ?? ''))}" style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap;margin:22px 0">${boxes}</div>${btn(c.button as never, false, resolveHref)}</div>${script}`);
    }
    case 'newsletter': {
      // v7.0: email capture posting to the same validated form endpoint as
      // the Contact section. Best with a dedicated form whose only required
      // field is the email field (picked automatically when present).
      const wanted = c.formId ? String(c.formId) : '';
      const forms = snap.forms;
      const emailOf = (f: Snapshot['forms'][number]) => (((f.fields as Array<Record<string, unknown>>) ?? [])).find((x) => x.type === 'email');
      const requiredOf = (f: Snapshot['forms'][number]) => (((f.fields as Array<Record<string, unknown>>) ?? [])).filter((x) => x.required);
      const form = (wanted ? forms.find((f) => String(f.id) === wanted) : undefined)
        ?? forms.find((f) => emailOf(f) && requiredOf(f).every((x) => x.type === 'email'))
        ?? forms[0];
      const emailField = form ? emailOf(form) : undefined;
      const fieldName = String(emailField?.id ?? 'email');
      const formHtml = form
        ? `<form method="post" action="/api/preview/form${esc(base)}&amp;formId=${form.id}" style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;max-width:540px;margin:0 auto"><input type="text" name="_hp" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px" aria-hidden="true"><input type="hidden" name="_lang" value="${esc(lang)}"><input type="email" name="${esc(fieldName)}" required placeholder="${esc(tr(emailField?.placeholder, lang, d) || 'Your email address')}" style="flex:1;min-width:min(260px,100%);box-sizing:border-box;border:1px solid #cbd5e1;border-radius:var(--radius);padding:12px 14px;font-size:15px;background:#fff;color:#0f172a"><button type="submit" style="display:inline-block;background:var(--primary);color:#fff;padding:12px 22px;border-radius:var(--radius);font-weight:600;border:none;font-size:15px;cursor:pointer">${esc(String(c.buttonLabel ?? 'Subscribe'))}</button></form>`
        : `<p style="color:#64748b">Create a form in the Forms module to collect emails here.</p>`;
      return wrap(`<div style="text-align:center;max-width:640px;margin:0 auto">${heading(c.heading)}${para(c.body)}<div style="margin-top:18px">${formHtml}</div></div>`);
    }
    case 'logo-cloud': {
      // v7.0: infinitely scrolling logo strip (duplicated track, CSS
      // marquee); grid variant lays logos out statically.
      const logos = ((c.logos as Array<Record<string, unknown>>) ?? []).filter((l) => l && (l.name || l.image));
      const item = (l: Record<string, unknown>) => {
        const u = l.image ? mediaUrl(snap, l.image) : '';
        return u
          ? `<img src="${esc(u)}" alt="${esc(String(l.name ?? ''))}" style="height:36px;width:auto;max-width:160px;object-fit:contain;opacity:.75" onerror="this.style.display='none'">`
          : `<b style="font-family:var(--heading);font-size:19px;color:${headingColor};opacity:.7;white-space:nowrap">${esc(String(l.name ?? ''))}</b>`;
      };
      const inner = section.variant === 'grid'
        ? `<div style="display:flex;gap:36px;flex-wrap:wrap;justify-content:center;align-items:center;padding:8px 0">${logos.map((l) => `<span style="display:flex;align-items:center">${item(l)}</span>`).join('') || '<p style="color:#64748b">Add logos in the editor.</p>'}</div>`
        : `<div style="overflow:hidden;mask-image:linear-gradient(90deg,transparent,#000 8%,#000 92%,transparent);-webkit-mask-image:linear-gradient(90deg,transparent,#000 8%,#000 92%,transparent)"><div class="cms-marquee-track" style="padding:10px 0">${[...logos, ...logos].map((l) => `<span style="display:flex;align-items:center;flex-shrink:0">${item(l)}</span>`).join('') || '<p style="color:#64748b">Add logos in the editor.</p>'}</div></div>`;
      return wrap(`${heading(c.heading)}${inner}`);
    }
    case 'embed': {
      // v5.0: normalize before embedding — YouTube watch/shorts/youtu.be
      // links become /embed/ID (raw watch URLs show a broken grey box in an
      // iframe), Vimeo maps to the player, mp4/webm play in <video>.
      const kind = String(c.kind ?? '');
      const url = String(c.url ?? '');
      const embed = kind === 'html' ? null : normalizeEmbedUrl(kind, url);
      let body = '';
      if (kind === 'html') {
        body = `<div>${richText(String(c.html ?? ''))}</div>`;
      } else if (embed?.kind === 'file') {
        body = `<video controls playsinline preload="metadata" src="${esc(embed.src)}" style="width:100%;aspect-ratio:16/9;border-radius:12px;background:#000"></video>`;
      } else if (embed?.kind === 'map') {
        body = `<iframe title="Map" loading="lazy" src="${esc(embed.src)}" style="width:100%;height:340px;border:0;border-radius:12px"></iframe>`;
      } else if (embed) {
        body = `<iframe title="Video" loading="lazy" src="${esc(embed.src)}" style="width:100%;aspect-ratio:16/9;border:0;border-radius:12px" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
      }
      if (section.variant === 'full-width') {
        return `<section style="padding:44px 0"><div style="max-width:${typeof box.maxWidth === 'number' ? `${box.maxWidth}px` : '100%'};margin:0 auto;padding:${box.padding}">${heading(c.heading)}${body}</div></section>`;
      }
      return wrap(`${heading(c.heading)}${body}`);
    }
    case 'footer': {
      // v5.0 parity: menu links + normalized socials (Twitter/X handles)
      // + primary location + copyright — the old renderer showed only the
      // site name and footer text.
      const primary = snap.locations.find((l) => l.isPrimary);
      const socials = ((c.social as Array<Record<string, unknown>>) ?? [])
        .map((s) => ({ network: socialNetwork(s.network), href: socialHref(s.network, s.url) }))
        .filter((s) => s.href);
      const layout = section.variant === 'simple' ? 'simple' : snap.theme?.footerLayout === 'simple' && section.variant !== 'columns' ? 'simple' : 'columns';
      const year = new Date().getFullYear();
      const copyright = String(c.copyright ?? '') || `© ${year} ${snap.website.name}. All rights reserved.`;
      const socialHtml = socials.length
        ? `<div><b style="color:#fff;display:block;margin-bottom:10px">Follow us</b><div style="display:flex;gap:10px;flex-wrap:wrap">${socials.map((s) => `<a href="${esc(s.href as string)}" target="_blank" rel="noreferrer" style="border:1px solid rgba(255,255,255,0.4);border-radius:9999px;padding:4px 12px;color:#fff;text-decoration:none;font-size:13px;font-weight:600">${esc(s.network.label)}</a>`).join('')}</div></div>`
        : '';
      const locHtml = c.showPrimaryLocation && primary
        ? `<div><b style="color:#fff;display:block;margin-bottom:10px">${esc(tr(primary.name, lang, d))}</b><div style="line-height:1.6">${esc(tr(primary.address, lang, d))}</div></div>`
        : '';
      const menuCol = `<div><b style="color:#fff;display:block;margin-bottom:10px">Menu</b><div style="display:flex;flex-direction:column;gap:8px">${menuLinks(snap.menus.footer, 'footer')}</div></div>`;
      const brandCol = `<div><b style="color:#fff;font-family:var(--heading);font-size:18px">${esc(snap.website.name)}</b>${c.text ? `<p style="line-height:1.6;margin:10px 0">${esc(c.text)}</p>` : ''}</div>`;
      const cols = layout === 'columns'
        ? `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr));gap:24px">${brandCol}${menuCol}${locHtml}${socialHtml}</div>`
        : `<div>${brandCol}<div style="display:flex;gap:18px;flex-wrap:wrap;align-items:center;margin:10px 0">${menuLinks(snap.menus.footer, 'footer')}</div>${socialHtml}${locHtml}</div>`;
      return `<footer style="background:var(--secondary);color:#e2e8f0;padding:44px 0 26px"><div style="${boxStyle}">${cols}<div style="border-top:1px solid rgba(255,255,255,0.25);margin-top:26px;padding-top:16px;font-size:13px;display:flex;flex-wrap:wrap;gap:12px;justify-content:space-between"><span>${esc(copyright)}</span>${snap.website.languages.length > 1 ? `<span>${esc(snap.website.languages.map(languageLabel).join(' · '))}</span>` : ''}</div></div></footer>`;
    }
    default:
      return wrap(`<p style="color:#64748b">[${esc(section.type)} section]</p>`);
  }
}

/** v5.0 shared page CSS for the preview renderer (mobile nav via <details>). */
const PREVIEW_CSS = `
body{margin:0;font-family:var(--body,Inter),system-ui,sans-serif;background:#fff;color:#0f172a;overflow-x:hidden}
html{scroll-behavior:smooth}
.cms-mnav{display:none}
.cms-mnav summary{list-style:none;cursor:pointer;border:1px solid #cbd5e1;border-radius:8px;padding:8px 14px;font-weight:600;font-size:14px;background:#fff;color:#0f172a}
.cms-mnav summary::-webkit-details-marker{display:none}
.cms-mnav[open] summary{margin-bottom:8px}
section{content-visibility:auto;contain-intrinsic-size:auto 520px}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
.cms-hasdrop:hover .cms-dropmenu,.cms-hasdrop:focus-within .cms-dropmenu{display:flex !important}
@media (max-width:760px){.cms-nav{display:none !important}.cms-mnav{display:block}.cms-dropmenu{position:static !important;display:flex !important;box-shadow:none;border:0;padding:2px 0 2px 14px;min-width:0}}
@keyframes cms-fade-up{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:none}}
@keyframes cms-fade-in{from{opacity:0}to{opacity:1}}
@keyframes cms-slide-left{from{opacity:0;transform:translateX(-24px)}to{opacity:1;transform:none}}
@keyframes cms-slide-right{from{opacity:0;transform:translateX(24px)}to{opacity:1;transform:none}}
@keyframes cms-zoom-in{from{opacity:0;transform:scale(.96)}to{opacity:1;transform:none}}
.cms-anim-fade-up{animation:cms-fade-up .7s ease both}
.cms-anim-fade-in{animation:cms-fade-in .7s ease both}
.cms-anim-slide-left{animation:cms-slide-left .7s ease both}
.cms-anim-slide-right{animation:cms-slide-right .7s ease both}
.cms-anim-zoom-in{animation:cms-zoom-in .7s ease both}
@media (prefers-reduced-motion:reduce){.cms-anim-fade-up,.cms-anim-fade-in,.cms-anim-slide-left,.cms-anim-slide-right,.cms-anim-zoom-in,.cms-marquee-track{animation:none !important}}
@keyframes cms-marquee{from{transform:translateX(0)}to{transform:translateX(-50%)}}
.cms-marquee-track{display:flex;gap:48px;width:max-content;animation:cms-marquee 24s linear infinite}
@media (max-width:760px){.cms-hide-m{display:none !important}}
@media (min-width:761px){.cms-hide-d{display:none !important}}
.cms-btt{position:fixed;right:18px;bottom:18px;width:44px;height:44px;border-radius:9999px;background:var(--primary);color:#fff;display:flex;align-items:center;justify-content:center;text-decoration:none;font-size:20px;z-index:80;box-shadow:0 8px 20px rgba(15,23,42,.25)}
`;

/** v6.0 SEO + social head: meta description, Open Graph / Twitter cards,
 *  theme-color, a generated OG image (GET /api/v1/og) when the page has no
 *  share image, and JSON-LD structured data (WebSite / BlogPosting). */
function seoHead(snap: Snapshot, o: { title: string; description: string; image: string; type: string; origin: string; lang: string; publishedAt?: string | null; author?: string }): string {
  const site = snap.website.siteUrl?.replace(/\/$/, '') ?? '';
  const imgAbs = o.image ? (/^https?:\/\//.test(o.image) ? o.image : site ? `${site}${o.image.startsWith('/') ? '' : '/'}${o.image}` : o.image) : '';
  const ogImage = imgAbs || (o.origin ? `${o.origin}/api/v1/og?websiteId=${snap.website.id}&lang=${encodeURIComponent(o.lang)}&title=${encodeURIComponent(o.title)}` : '');
  const ld: Record<string, unknown> = o.type === 'article'
    ? { '@context': 'https://schema.org', '@type': 'BlogPosting', headline: o.title, ...(o.description ? { description: o.description } : {}), ...(imgAbs ? { image: [imgAbs] } : {}), ...(o.publishedAt ? { datePublished: o.publishedAt } : {}), ...(o.author ? { author: { '@type': 'Person', name: o.author } } : {}), inLanguage: o.lang, publisher: { '@type': 'Organization', name: snap.website.name } }
    : { '@context': 'https://schema.org', '@type': 'WebSite', name: tr(snap.seo?.siteTitle, o.lang, snap.website.defaultLanguage) || snap.website.name, url: site || undefined, inLanguage: o.lang, publisher: { '@type': 'Organization', name: snap.website.name } };
  const ldJson = JSON.stringify(ld).replace(/</g, '\\u003c');
  return `${o.description ? `<meta name="description" content="${esc(o.description)}">` : ''}<meta name="theme-color" content="${esc(snap.theme?.primaryColor ?? '#2563eb')}"><meta property="og:type" content="${o.type}"><meta property="og:title" content="${esc(o.title)}">${o.description ? `<meta property="og:description" content="${esc(o.description)}">` : ''}${site ? `<meta property="og:site_name" content="${esc(snap.website.name)}">` : ''}${ogImage ? `<meta property="og:image" content="${esc(ogImage)}">` : ''}<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(o.title)}">${o.description ? `<meta name="twitter:description" content="${esc(o.description)}">` : ''}${ogImage ? `<meta name="twitter:image" content="${esc(ogImage)}">` : ''}<script type="application/ld+json">${ldJson}</script>`;
}

/** v7.0 page FX: pricing monthly/yearly toggle, hero parallax, and
 *  count-up stats. Included only when the rendered HTML opts in via
 *  .cms-bill-toggle / .cms-parallax / [data-count]. Eleven lines of vanilla
 *  JS — no framework, works in the static preview HTML. */
const FX_SCRIPT = `<script>(function(){
document.querySelectorAll('.cms-bill-toggle').forEach(function(t){t.addEventListener('change',function(){document.querySelectorAll('[data-m]').forEach(function(el){el.textContent=t.checked?el.getAttribute('data-y'):el.getAttribute('data-m');});});});
var px=document.querySelectorAll('.cms-parallax');
if(px.length){var onScroll=function(){px.forEach(function(el){var r=el.parentElement.getBoundingClientRect();var y=(r.top+r.height/2-window.innerHeight/2)*-0.08;el.style.transform='translateY('+y+'px) scale(1.15)';});};window.addEventListener('scroll',onScroll,{passive:true});onScroll();}
document.querySelectorAll('[data-count]').forEach(function(el){var raw=el.getAttribute('data-count')||'';var target=parseFloat(raw.replace(/[^0-9.]/g,''));if(isNaN(target))return;var suffix=raw.replace(/^[0-9.,]+/,'');var io=new IntersectionObserver(function(en){en.forEach(function(x){if(!x.isIntersecting)return;io.disconnect();var t0=performance.now();function step(t){var p=Math.min(1,(t-t0)/1200);el.textContent=Math.round(target*(1-Math.pow(1-p,3))).toLocaleString()+suffix;if(p<1)requestAnimationFrame(step);}requestAnimationFrame(step);});});io.observe(el);});
})();</script>`;

function renderPageHtml(snap: Snapshot, page: SnapshotPage, lang: string, base = '', banner = '', origin = ''): string {
  const theme = snap.theme;
  const radius = theme?.buttonStyle === 'pill' ? '9999px' : theme?.buttonStyle === 'square' ? '0px' : '0.5rem';
  const customCss = theme?.customCss ? `<style>${theme.customCss.replace(/<\/style/gi, '')}</style>` : '';
  const dflt = snap.website.defaultLanguage;
  const title = tr(page.seo.title, lang, dflt) || tr(page.title, lang, dflt);
  const desc = stripHtml(tr(page.seo.description, lang, dflt) || tr(snap.seo?.defaultDescription, lang, dflt), 160);
  const seoImg = page.seo.image || (snap.seo?.defaultShareImageId != null ? (snap.media[String(snap.seo.defaultShareImageId)]?.url ?? '') : '');
  const seen = new Set<string>();
  const bodyHtml = page.sections.map((s) => { const alias = SECTION_ANCHOR_IDS[s.type] ?? ''; const use = alias && !seen.has(alias) ? alias : ''; if (alias) seen.add(alias); return renderSection(snap, s, lang, base, use); }).join('');
  const footerSec = page.sections.find((s) => s.type === 'footer');
  const footerContent = ((footerSec?.content ?? {}) as Record<string, unknown>);
  const showBtt = Boolean(footerSec) && footerContent.showBackToTop !== false;
  const fx = /data-count=|cms-parallax|cms-bill-toggle/.test(bodyHtml) ? FX_SCRIPT : '';
  return `<!doctype html>
<html lang="${esc(lang)}" dir="${isRtlLanguage(lang) ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
${seoHead(snap, { title, description: desc, image: seoImg, type: 'website', origin, lang })}
<style>
:root{--primary:${esc(theme?.primaryColor ?? '#2563eb')};--secondary:${esc(theme?.secondaryColor ?? '#1e40af')};--accent:${esc(theme?.accentColor ?? '#f59e0b')};--radius:${radius};--heading:${esc(theme?.headingFont ?? 'Inter')};--body:${esc(theme?.bodyFont ?? 'Inter')}}
${PREVIEW_CSS}
</style>${customCss}</head>
<body id="top">${banner}${bodyHtml}${showBtt ? '<a class="cms-btt" href="#top" aria-label="Back to top">&#8593;</a>' : ''}${fx}</body></html>`;
}

// REDESIGN v3.7: blog post detail view for the preview renderer, reached via
// ?post=<slug> from Blog Listing "Read more" links and POST menu items.
// Uses the home page's header/footer sections so the post sits inside the
// site chrome. Published posts only (snapshot already filters drafts out).
function renderPostHtml(snap: Snapshot, post: Snapshot['posts'][number], lang: string, base: string, origin = ''): string {
  const theme = snap.theme;
  const d = snap.website.defaultLanguage;
  const radius = theme?.buttonStyle === 'pill' ? '9999px' : theme?.buttonStyle === 'square' ? '0px' : '0.5rem';
  const customCss = theme?.customCss ? `<style>${theme.customCss.replace(/<\/style/gi, '')}</style>` : '';
  const title = tr(post.seo.title, lang, d) || tr(post.title, lang, d);
  const homePage = snap.pages.find((p) => p.isHome) ?? snap.pages[0];
  const headerSection = homePage?.sections.find((s) => s.type === 'header');
  const footerSection = homePage?.sections.find((s) => s.type === 'footer');
  const date = post.publishedAt && !Number.isNaN(new Date(post.publishedAt).getTime())
    ? new Date(post.publishedAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
    : '';
  const meta = [date, post.author?.name, readingMinutes(tr(post.body, lang, d)) + ' min read'].filter(Boolean).join(' · ');
  const image = post.featuredImageId != null
    ? img(snap, String(post.featuredImageId), lang, tr(post.title, lang, d), 'width:100%;max-width:880px;aspect-ratio:16/9;object-fit:cover;margin:0 auto 24px;border-radius:16px', true)
    : '';
  const postSlugNow = tr(post.slug, lang, d);
  const shareUrl = snap.website.siteUrl
    ? `${snap.website.siteUrl.replace(/\/$/, '')}/blog/${postSlugNow.replace(/^\/+/, '')}`
    : `/blog/${postSlugNow.replace(/^\/+/, '')}`;
  const shareHtml = `<div style="border-top:1px solid #e2e8f0;margin-top:28px;padding-top:18px;display:flex;flex-wrap:wrap;gap:10px;align-items:center"><span style="font-size:13px;font-weight:600;color:#64748b">Share:</span>${shareUrls(tr(post.title, lang, d), shareUrl).map((s) => `<a href="${esc(s.href)}" target="_blank" rel="noreferrer" style="border:1px solid var(--primary);color:var(--primary);border-radius:9999px;padding:4px 12px;font-size:13px;font-weight:600;text-decoration:none">${esc(s.label)}</a>`).join('')}</div>`;
  const bodyHtml = `<section style="padding:44px 0"><div style="max-width:760px;margin:0 auto;padding:0 24px"><a href="${esc(base)}" style="color:var(--primary);font-weight:600;font-size:13px;text-decoration:none">← Back to site</a><h1 style="font-family:var(--heading);font-size:38px;line-height:1.15;margin:16px 0 8px;color:var(--heading2)">${esc(tr(post.title, lang, d))}</h1>${meta ? `<div style="color:#64748b;font-size:13px;margin-bottom:20px">${esc(meta)}</div>` : ''}${image}${tr(post.excerpt, lang, d) ? `<p style="font-size:17px;line-height:1.65;color:#334155">${esc(tr(post.excerpt, lang, d))}</p>` : ''}<div style="line-height:1.7;color:#1e293b">${richText(String(tr(post.body, lang, d) ?? ''))}</div>${shareHtml}</div></section>`;
  const headingHexPost = theme?.secondaryColor ?? '#1e40af';
  const headingColorPost = contrastRatio(headingHexPost, '#ffffff') >= 2.5 ? headingHexPost : '#0f172a';
  return `<!doctype html>
<html lang="${esc(lang)}" dir="${isRtlLanguage(lang) ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
${seoHead(snap, { title, description: stripHtml(tr(post.seo.description, lang, d) || tr(post.excerpt, lang, d) || tr(post.body, lang, d), 160), image: post.seo.image || (post.featuredImageId != null ? (snap.media[String(post.featuredImageId)]?.url ?? '') : ''), type: 'article', origin, lang, publishedAt: post.publishedAt, author: post.author?.name })}
<style>
:root{--primary:${esc(theme?.primaryColor ?? '#2563eb')};--secondary:${esc(theme?.secondaryColor ?? '#1e40af')};--accent:${esc(theme?.accentColor ?? '#f59e0b')};--radius:${radius};--heading:${esc(theme?.headingFont ?? 'Inter')};--body:${esc(theme?.bodyFont ?? 'Inter')};--heading2:${headingColorPost}}
${PREVIEW_CSS}
</style>${customCss}</head>
<body>${headerSection ? renderSection(snap, headerSection, lang, base) : ''}${bodyHtml}${footerSection ? renderSection(snap, footerSection, lang, base) : ''}</body></html>`;
}

export async function GET(req: NextRequest) {
  const websiteId = parsePositiveSafeInteger(req.nextUrl.searchParams.get('websiteId'));
  const pageId = parsePositiveSafeInteger(req.nextUrl.searchParams.get('pageId'));
  const token = req.nextUrl.searchParams.get('token');
  const langParam = req.nextUrl.searchParams.get('lang');
  const postSlug = req.nextUrl.searchParams.get('post');
  if (!websiteId) {
    return new NextResponse('Missing websiteId.', { status: 400 });
  }

  try {
    let authorized = false;
    if (token) {
      const link = await db.previewLink.findUnique({ where: { token } });
      if (link && link.websiteId === websiteId && link.expiresAt > new Date()) authorized = true;
    }
    if (!authorized) {
      // Editor iframe: same-origin session with VIEW on pages.
      await requireWebsiteAccess(websiteId, 'pages', 'VIEW');
      authorized = true;
    }
    if (!authorized) throw new ActionError('Not authorized.');

    const snap = await buildSnapshot(websiteId);
    const lang = langParam && snap.website.languages.includes(langParam) ? langParam : snap.website.defaultLanguage;
    // Base query string for in-preview navigation (menus, Read more, Back),
    // preserving the preview token + language.
    const catQ = req.nextUrl.searchParams.get('category');
    const base = `?websiteId=${websiteId}${token ? `&token=${encodeURIComponent(token)}` : ''}&lang=${encodeURIComponent(lang)}${catQ && /^\d+$/.test(catQ) ? `&category=${catQ}` : ''}`;
    const origin = req.nextUrl.origin;
    // v6.0: ETag revalidation (hash of the rendered HTML) — repeat views
    // with a matching If-None-Match get a bodyless 304. Token (shared)
    // previews may be privately cached 15s; editor session previews stay
    // no-store so draft edits always show immediately.
    const respond = (html: string): NextResponse => {
      const etag = makeETag([html]);
      const headers: Record<string, string> = {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': token ? 'private, max-age=15, stale-while-revalidate=30' : 'no-store',
        'X-Robots-Tag': 'noindex',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        ETag: etag,
      };
      if (req.headers.get('if-none-match') === etag) return new NextResponse(null, { status: 304, headers });
      return new NextResponse(html, { headers });
    };
    if (postSlug) {
      const post = snap.posts.find(
        (p) => tr(p.slug, lang, snap.website.defaultLanguage) === postSlug || tr(p.slug, snap.website.defaultLanguage, snap.website.defaultLanguage) === postSlug,
      );
      if (!post) return new NextResponse('Post not found.', { status: 404 });
      return respond(renderPostHtml(snap, post, lang, base, origin));
    }
    const page = snap.pages.find((p) => p.id === pageId) ?? snap.pages.find((p) => p.isHome);
    if (!page) return new NextResponse('Page not found.', { status: 404 });
    // v5.0: contact-form outcome banners (redirected back from
    // POST /api/preview/form with ?formSent=1 / ?formError=...).
    const formSent = req.nextUrl.searchParams.get('formSent');
    const formError = req.nextUrl.searchParams.get('formError');
    const banner = formSent
      ? `<div style="background:#f0fdf4;color:#166534;border-bottom:1px solid #86efac;padding:14px 24px;text-align:center;font-weight:600">Thank you! Your message has been sent.</div>`
      : formError
        ? `<div style="background:#fef2f2;color:#991b1b;border-bottom:1px solid #fca5a5;padding:14px 24px;text-align:center;font-weight:600">${esc(formError.slice(0, 200))}</div>`
        : '';
    return respond(renderPageHtml(snap, page, lang, base, banner, origin));
  } catch (e) {
    if (e instanceof ActionError) return new NextResponse(esc(e.message), { status: 403 });
    console.error('[preview]', e);
    return new NextResponse('Preview failed.', { status: 500 });
  }
}
