export function slugify(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'page';
}

/** Appends -2, -3… until `isTaken` returns false. */
export async function uniqueSlug(base: string, isTaken: (s: string) => Promise<boolean>): Promise<string> {
  let candidate = base;
  for (let i = 2; await isTaken(candidate); i++) candidate = `${base}-${i}`;
  return candidate;
}
