export function templateSupportedKeys(supportedSections: unknown): string[] | null {
  const raw = (supportedSections as { sections?: Array<{ key: string }> } | null)?.sections;
  if (Array.isArray(raw) && raw.length) return raw.map((section) => section.key);
  return null;
}
