/** Colour contrast helpers (WCAG 2.x) and curated theme options (F6.1, F6.2). Pure: safe on client and server. */

/** Curated font list offered for headings and body text (F6.2). */
export const THEME_FONTS = [
  'Inter',
  'Roboto',
  'Open Sans',
  'Lato',
  'Montserrat',
  'Poppins',
  'Source Sans 3',
  'Nunito',
  'Raleway',
  'Work Sans',
  'Playfair Display',
  'Merriweather',
  'Lora',
  'DM Serif Display',
] as const;

export const BUTTON_STYLES = ['rounded', 'square', 'pill'] as const;
export type ButtonStyle = (typeof BUTTON_STYLES)[number];

/** v5.0 layout possibilities (Theme): content container width for every section. */
export const LAYOUT_WIDTHS = ['boxed', 'wide', 'full'] as const;
export type LayoutWidth = (typeof LAYOUT_WIDTHS)[number];

/** v5.0 header possibilities (Theme): logo-left = menu right (default),
 *  logo-right = menu left, centered = logo above a centered menu row. */
export const HEADER_LAYOUTS = ['logo-left', 'logo-right', 'centered'] as const;
export type HeaderLayout = (typeof HEADER_LAYOUTS)[number];

export const FOOTER_LAYOUTS = ['simple', 'columns'] as const;
export type FooterLayout = (typeof FOOTER_LAYOUTS)[number];

export const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

export function hexToRgb(hex: string): [number, number, number] | null {
  if (!HEX_COLOR.test(hex)) return null;
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Relative luminance as defined by WCAG. */
export function luminance(hex: string): number {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0;
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contrast ratio between two hex colours, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

export const AA_NORMAL = 4.5;

export interface ContrastCheck {
  colorName: string;
  color: string;
  text: 'White' | 'Black';
  ratio: number;
  passesAA: boolean;
  message: string;
}

/** Checks white and black text on each brand colour, e.g. "White text on primary: 3.1:1, fails AA". */
export function themeContrastChecks(colors: Record<string, string>): ContrastCheck[] {
  const out: ContrastCheck[] = [];
  for (const [colorName, color] of Object.entries(colors)) {
    if (!HEX_COLOR.test(color)) continue;
    for (const [text, hex] of [['White', '#FFFFFF'], ['Black', '#000000']] as const) {
      const ratio = contrastRatio(color, hex);
      const passesAA = ratio >= AA_NORMAL;
      out.push({
        colorName, color, text, ratio, passesAA,
        message: `${text} text on ${colorName}: ${ratio.toFixed(1)}:1, ${passesAA ? 'passes' : 'fails'} AA`,
      });
    }
  }
  return out;
}

/** Picks white or black, whichever reads better on the given background. */
export function readableTextOn(bg: string): '#FFFFFF' | '#000000' {
  return contrastRatio(bg, '#FFFFFF') >= contrastRatio(bg, '#000000') ? '#FFFFFF' : '#000000';
}

export function buttonRadius(style: string): string {
  return style === 'pill' ? '9999px' : style === 'square' ? '0px' : '0.5rem';
}
