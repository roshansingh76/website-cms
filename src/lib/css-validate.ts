/** Validation for theme custom CSS (F6.5). Pure: safe on client and server. */

export const MAX_CUSTOM_CSS_BYTES = 50 * 1024;

/** Returns an error message, or null when the CSS is acceptable. */
export function validateCustomCss(css: string): string | null {
  const bytes = new TextEncoder().encode(css).length;
  if (bytes > MAX_CUSTOM_CSS_BYTES) return `Custom CSS is too large (${Math.ceil(bytes / 1024)}KB, max 50KB).`;

  // Structural scan: braces, comments and strings must be balanced.
  let depth = 0;
  let line = 1;
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === '\n') line++;
    if (c === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      if (end === -1) return `Unclosed comment starting on line ${line}.`;
      line += (css.slice(i, end).match(/\n/g) ?? []).length;
      i = end + 1;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      for (; j < css.length; j++) {
        if (css[j] === '\\') { j++; continue; }
        if (css[j] === c) break;
        if (css[j] === '\n') return `Unclosed string on line ${line}.`;
      }
      if (j >= css.length) return `Unclosed string on line ${line}.`;
      i = j;
      continue;
    }
    if (c === '{') depth++;
    if (c === '}') {
      depth--;
      if (depth < 0) return `Unexpected "}" on line ${line}.`;
    }
  }
  if (depth !== 0) return 'Unbalanced braces: a "{" is never closed.';

  // Dangerous constructs (checked on a normalised copy so escapes and comments can't hide them).
  const normalised = css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/\\(.)/g, '$1')
    .toLowerCase();
  if (/<\/?\s*style/.test(normalised)) return 'Custom CSS may not contain "</style".';
  if (/<\s*\/?\s*script/.test(normalised)) return 'Custom CSS may not contain script tags.';
  if (/expression\s*\(/.test(normalised)) return 'CSS expressions are not allowed.';
  if (/javascript\s*:/.test(normalised)) return '"javascript:" URLs are not allowed.';
  if (/@import\s+(url\(\s*)?["']?\s*(https?:)?\/\//.test(normalised)) return '@import of external (http) URLs is not allowed.';
  if (/behavior\s*:|-moz-binding/.test(normalised)) return 'behavior and -moz-binding are not allowed.';
  return null;
}
