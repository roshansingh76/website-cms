/**
 * Shared layout + embed + social helpers for EVERY site renderer
 * (editor draft preview `LivePreviewDraft` and the published HTML in
 * `/api/preview`). Pure functions only — safe on server and client.
 *
 * v5.0 possibilities encoded here (stored on Theme, overridable per section
 * via content JSON — the section validator only checks declared schema
 * fields, so these extra keys are preserved):
 *   width:      'boxed' | 'wide' | 'full'          (content.width)
 *   hero side:  'left' | 'right' | 'background'    (content.mediaSide / variant)
 *   menu pos:   'right' | 'left' | 'center'        (content.menuPosition / headerLayout)
 */

export type WidthMode = 'boxed' | 'wide' | 'full';

/** Max content width (px) for a width mode; `full` has no cap — the
 *  section's side padding (see containerPadding) keeps content off the edge. */
export const CONTAINER_MAX_WIDTH: Record<WidthMode, number | null> = {
  boxed: 1200,
  wide: 1400,
  full: null,
};

export function resolveWidthMode(value: unknown, fallback?: unknown): WidthMode {
  const pick = (v: unknown): WidthMode | null =>
    v === 'wide' || v === 'full' ? v : v === 'boxed' ? 'boxed' : null;
  return pick(value) ?? pick(fallback) ?? 'boxed';
}

/** Horizontal padding for a width mode (CSS string). Full-width sections
 *  breathe with the viewport instead of hugging the screen edge. */
export function containerPadding(mode: WidthMode): string {
  return mode === 'full' ? '0 clamp(20px, 4vw, 64px)' : '0 24px';
}

/** Inline style fragment shared by both renderers. */
export function containerStyle(
  value: unknown,
  fallback?: unknown,
): { maxWidth: number | '100%'; margin: string; padding: string; widthMode: WidthMode } {
  const widthMode = resolveWidthMode(value, fallback);
  const max = CONTAINER_MAX_WIDTH[widthMode];
  return {
    maxWidth: max ?? '100%',
    margin: '0 auto',
    padding: containerPadding(widthMode),
    widthMode,
  };
}

// ── Embeds ─────────────────────────────────────────────────────────────────────

/**
 * Turns a pasted video/map URL into something an <iframe> can actually load.
 * Fixes the classic broken preview: a YouTube *watch* URL (or youtu.be short
 * link / Shorts link) refuses to load in an iframe and shows a grey broken
 * box — it must be rewritten to /embed/VIDEO_ID first.
 * Returns:
 *   { kind: 'video' | 'map' | 'file', src }  — embeddable, safe to iframe
 *   null                                     — not embeddable; link out instead
 */
export function normalizeEmbedUrl(
  kind: unknown,
  rawUrl: unknown,
): { kind: 'video' | 'map' | 'file'; src: string } | null {
  const url = String(rawUrl ?? '').trim();
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;

  const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
  const path = parsed.pathname;

  // YouTube: watch?v=, youtu.be/, /shorts/, /embed/, /live/
  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtu.be' || host === 'youtube-nocookie.com') {
    let id = '';
    if (host === 'youtu.be') id = path.split('/').filter(Boolean)[0] ?? '';
    else if (path.startsWith('/shorts/') || path.startsWith('/embed/') || path.startsWith('/live/')) {
      id = path.split('/').filter(Boolean)[1] ?? '';
    } else {
      id = parsed.searchParams.get('v') ?? '';
    }
    if (id && /^[\w-]{6,20}$/.test(id)) {
      return { kind: 'video', src: `https://www.youtube-nocookie.com/embed/${id}` };
    }
    return { kind: 'video', src: url };
  }

  // Vimeo: vimeo.com/123456 -> player.vimeo.com/video/123456
  if (host === 'vimeo.com') {
    const id = path.split('/').filter(Boolean)[0] ?? '';
    if (/^\d+$/.test(id)) return { kind: 'video', src: `https://player.vimeo.com/video/${id}` };
  }
  if (host === 'player.vimeo.com') return { kind: 'video', src: url };

  // Direct video files play in a <video>, never an iframe.
  if (/\.(mp4|webm|ogg|mov)(\?.*)?$/i.test(path)) return { kind: 'file', src: url };

  // Google Maps embeds (maps.google.com / google.* /maps, output=embed, bing maps)
  if (/google\./.test(host) || host.endsWith('bing.com')) {
    return { kind: 'map', src: url };
  }
  if (String(kind) === 'map') return { kind: 'map', src: url };
  if (String(kind) === 'video') return { kind: 'video', src: url };
  return null;
}

// ── Social links ───────────────────────────────────────────────────────────────

export interface KnownSocial {
  key: string;
  label: string;
  /** e.g. "https://twitter.com/" for handle-style networks */
  base?: string;
}

/** Networks with a canonical label + handle URL. Twitter is a first-class
 *  citizen: `twitter`, `x`, `@handle`, `handle` and full URLs all work. */
export const SOCIAL_NETWORKS: KnownSocial[] = [
  { key: 'twitter', label: 'Twitter', base: 'https://twitter.com/' },
  { key: 'x', label: 'X (Twitter)', base: 'https://twitter.com/' },
  { key: 'facebook', label: 'Facebook', base: 'https://facebook.com/' },
  { key: 'instagram', label: 'Instagram', base: 'https://instagram.com/' },
  { key: 'linkedin', label: 'LinkedIn', base: 'https://linkedin.com/in/' },
  { key: 'youtube', label: 'YouTube', base: 'https://youtube.com/@' },
  { key: 'github', label: 'GitHub', base: 'https://github.com/' },
  { key: 'whatsapp', label: 'WhatsApp', base: 'https://wa.me/' },
];

export function socialNetwork(key: unknown): KnownSocial {
  const raw = String(key ?? '').trim().toLowerCase().replace(/^@/, '');
  const found = SOCIAL_NETWORKS.find((n) => n.key === raw);
  if (found) return found;
  // Free-text network: label is the capitalised key as typed.
  const label = raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : 'Link';
  return { key: raw || 'link', label };
}

/**
 * Resolves a stored social entry ({network, url}) to a safe href.
 * Accepts full URLs, bare handles (`@yourhandle`, `yourhandle`) and
 * protocol-less domains (`twitter.com/you`). Anything that is not a safe
 * http(s) URL after resolution becomes null (renderers skip/disable it
 * instead of emitting a dead `#` or a javascript: href).
 */
export function socialHref(network: unknown, url: unknown): string | null {
  const raw = String(url ?? '').trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) return raw;
  if (/^(javascript|data|vbscript):/i.test(raw)) return null;
  const known = socialNetwork(network);
  const isHandle = /^@?[\w.-]+$/.test(raw);
  if (known.base && isHandle) {
    const handle = raw.replace(/^@/, '');
    // WhatsApp wa.me needs digits-only (country code + number).
    if (known.key === 'whatsapp') {
      const digits = handle.replace(/\D/g, '');
      return digits ? `${known.base}${digits}` : null;
    }
    return `${known.base}${handle}`;
  }
  if (/^[\w.-]+\.[a-z]{2,}(\/\S*)?$/i.test(raw)) return `https://${raw.replace(/^\/+/, '')}`;
  return null;
}

// ── Section backgrounds (v5.0) ─────────────────────────────────────────────────

/** Preset background tokens offered in the editor (stored in content). */
export const BACKGROUND_PRESETS = [
  { value: '', label: 'None (theme/page)' },
  { value: 'white', label: 'White' },
  { value: 'slate', label: 'Soft grey' },
  { value: 'primary-soft', label: 'Primary tint' },
  { value: 'primary', label: 'Primary colour' },
  { value: 'secondary', label: 'Secondary colour' },
  { value: 'accent', label: 'Accent colour' },
  { value: 'dark', label: 'Dark' },
  { value: 'secondary-soft', label: 'Secondary tint' },
  { value: 'gradient', label: 'Gradient (primary to secondary)' },
  { value: 'gradient-dark', label: 'Gradient dark' },
  { value: 'gradient-sunset', label: 'Gradient sunset (accent to primary)' },
] as const;

export interface ResolvedBackground {
  /** CSS colour for the section element ('' = no background set). */
  css: string;
  /** Solid hex behind the CSS (for contrast math), or null when unknown. */
  hex: string | null;
}

const HEX6 = /^#[0-9a-fA-F]{6}$/;

/**
 * Resolves content.backgroundColor to a CSS colour + a hex for contrast.
 * Accepts preset tokens ('white' | 'slate' | 'dark' | 'primary' |
 * 'secondary' | 'accent' | 'primary-soft') or any custom #rrggbb hex from
 * the editor colour picker. Anything else is ignored (no background) —
 * never emit an unvalidated user string into a style attribute.
 */
export function resolveSectionBackground(
  value: unknown,
  theme?: { primaryColor?: string; secondaryColor?: string; accentColor?: string } | null,
): ResolvedBackground {
  const raw = String(value ?? '').trim();
  if (!raw) return { css: '', hex: null };
  if (HEX6.test(raw)) return { css: raw, hex: raw };
  const primary = theme?.primaryColor && HEX6.test(theme.primaryColor) ? theme.primaryColor : '#2563eb';
  const secondary = theme?.secondaryColor && HEX6.test(theme.secondaryColor) ? theme.secondaryColor : '#1e40af';
  const accent = theme?.accentColor && HEX6.test(theme.accentColor) ? theme.accentColor : '#f59e0b';
  switch (raw) {
    case 'white': return { css: '#ffffff', hex: '#ffffff' };
    case 'slate': return { css: '#f8fafc', hex: '#f8fafc' };
    case 'dark': return { css: '#0f172a', hex: '#0f172a' };
    case 'primary': return { css: primary, hex: primary };
    case 'secondary': return { css: secondary, hex: secondary };
    case 'accent': return { css: accent, hex: accent };
    case 'primary-soft': return { css: `${primary}1a`, hex: '#ffffff' };
    case 'secondary-soft': return { css: `${secondary}1a`, hex: '#ffffff' };
    case 'gradient': return { css: `linear-gradient(135deg, ${primary}, ${secondary})`, hex: primary };
    case 'gradient-dark': return { css: `linear-gradient(135deg, #0f172a, ${secondary})`, hex: '#0f172a' };
    case 'gradient-sunset': return { css: `linear-gradient(135deg, ${accent}, ${primary})`, hex: primary };
    default: return { css: '', hex: null };
  }
}

/** Share URLs for blog posts (visitor clicks — nothing is sent until then). */
export function shareUrls(title: string, url: string): Array<{ network: string; label: string; href: string }> {
  const t = encodeURIComponent(title || '');
  const u = encodeURIComponent(url || '');
  return [
    { network: 'twitter', label: 'Twitter / X', href: `https://twitter.com/intent/tweet?text=${t}&url=${u}` },
    { network: 'facebook', label: 'Facebook', href: `https://www.facebook.com/sharer/sharer.php?u=${u}` },
    { network: 'linkedin', label: 'LinkedIn', href: `https://www.linkedin.com/sharing/share-offsite/?url=${u}` },
    { network: 'whatsapp', label: 'WhatsApp', href: `https://wa.me/?text=${encodeURIComponent(`${title} ${url}`.trim())}` },
  ];
}

// ── v6.0 performance + content helpers ────────────────────────────────────────

/** Estimated reading time in minutes (~200 wpm), minimum 1. Strips tags first. */
export function readingMinutes(text: unknown, wpm = 200): number {
  const plain = stripHtml(text);
  const words = plain ? plain.split(/\s+/).filter(Boolean).length : 0;
  return Math.max(1, Math.ceil(words / Math.max(50, wpm)));
}

/** Plain-text version of rich text: tags removed, common entities decoded,
 *  whitespace collapsed, optionally truncated. Used for meta descriptions,
 *  RSS items and search snippets. */
export function stripHtml(text: unknown, max = 0): string {
  const plain = String(text ?? '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
  return max > 0 && plain.length > max ? plain.slice(0, max).trimEnd() + '…' : plain;
}

/** Weak validator (ETag) from parts that change whenever content changes —
 *  lets browsers/CDNs revalidate with If-None-Match and get a cheap 304. */
export function makeETag(parts: Array<string | number | null | undefined>): string {
  const raw = parts.map((p) => String(p ?? '')).join('|');
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ raw.length;
  for (let i = 0; i < raw.length; i++) {
    const c = raw.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 + c, 0x85ebca6b) >>> 0;
  }
  return `W/"${h1.toString(16)}-${h2.toString(16)}"`;
}

// ── v6.1 proper menu/link resolution helpers ──────────────────────────────────

/** Section type -> stable anchor id. Renderers stamp this id on the FIRST
 *  section of each type on a page, so familiar hrefs like "#contact",
 *  "#about" or "#services" (used by seed content and typed by hand) jump
 *  to the right section instead of nowhere. */
export const SECTION_ANCHOR_IDS: Record<string, string> = {
  hero: 'hero', about: 'about', services: 'services', blog: 'blog',
  team: 'team', testimonials: 'testimonials', faq: 'faq', gallery: 'gallery',
  contact: 'contact', cta: 'cta',
  pricing: 'pricing', countdown: 'countdown', newsletter: 'newsletter', 'logo-cloud': 'logos',
};

/**
 * Normalizes a user-typed link (menu URL items, button hrefs) into a safe
 * href: blocks javascript:/data:/vbscript:, keeps http(s)/mailto/tel/#anchor
 * and internal "/path" links as-is, and upgrades bare domains
 * ("example.com/page") to https://. Returns null for empty/unsafe input.
 */
export function normalizeMenuUrl(raw: unknown): string | null {
  const url = String(raw ?? '').trim();
  if (!url) return null;
  if (/^(javascript|data|vbscript)\s*:/i.test(url)) return null;
  if (/^(https?:\/\/|mailto:|tel:|#|\/)/i.test(url)) return url;
  if (!/\s/.test(url) && /^[\w-]+(\.[\w-]+)+([/?#].*)?$/.test(url)) return 'https://' + url;
  return url;
}

/** True for absolute http(s) links (leave the preview in a new tab). */
export function isExternalHref(href: string): boolean {
  return /^https?:\/\//i.test(href);
}

/** Section vertical padding presets (content.paddingY in the editor). */
export const SECTION_PADDING: Record<string, string> = {
  none: '0px', sm: '24px', md: '44px', lg: '72px', xl: '112px',
};
export function sectionPaddingY(value: unknown): string {
  return SECTION_PADDING[String(value ?? '')] ?? '44px';
}

/** Known icon names (services items) -> emoji glyph. */
export const ICON_EMOJI: Record<string, string> = {
  code: '💻', web: '🌐', mobile: '📱', phone: '📱', cloud: '☁️', ai: '🤖',
  design: '🎨', chart: '📊', analytics: '📈', shield: '🔒', security: '🛡️',
  rocket: '🚀', bolt: '⚡', cart: '🛒', shop: '🛍️', mail: '✉️', globe: '🌍',
  lightbulb: '💡', idea: '💡', heart: '❤️', star: '⭐', check: '✓', clock: '🕐',
  calendar: '📅', message: '💬', users: '👥', settings: '⚙️', wrench: '🔧',
  camera: '📷', video: '🎥', music: '🎥', book: '📚', money: '💰', home: '🏠',
};
export function sectionIcon(icon: unknown): string {
  const s = String(icon ?? '').trim();
  if (!s) return '';
  const hit = ICON_EMOJI[s.toLowerCase()];
  if (hit) return hit;
  return [...s].length <= 2 ? s : '';
}

/** 1-5 star string for testimonial ratings (empty when unset/invalid). */
export function starRating(value: unknown): string {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n <= 0) return '';
  const c = Math.min(5, Math.max(1, n));
  return '★'.repeat(c) + '☆'.repeat(5 - c);
}
