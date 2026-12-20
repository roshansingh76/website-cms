import { randomToken, sha256 } from '@/lib/tokens';

const PREFIX = 'cms_live_';

/** Creates a new raw API key. Only the hash is persisted; show `raw` to the user once. */
export function generateApiKey(): { raw: string; prefix: string; hash: string } {
  const raw = `${PREFIX}${randomToken(24)}`;
  return { raw, prefix: raw.slice(0, PREFIX.length + 6), hash: sha256(raw) };
}

export function hashApiKey(raw: string): string {
  return sha256(raw);
}
