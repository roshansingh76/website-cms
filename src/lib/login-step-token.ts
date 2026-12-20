// ── REDESIGN: short-lived "step 1 verified" token for the two-step login ────
// Flow: login page calls previewLogin(email, password) → password verified
// once → this token is issued (HMAC-signed, 2-minute expiry) → the client
// calls signIn() with the token instead of re-sending the password, so
// authorize() does NOT pay a second bcrypt compare. If the account has 2FA,
// the token only gets the user to step 2 — authorize() still requires a valid
// TOTP code before minting a session.
// Server-side only (Node crypto) — never import from client components.
import { createHmac } from 'crypto';
import { safeEqual } from '@/lib/tokens';

const TTL_MS = 2 * 60_000;

function secret(): string {
  const s = process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET;
  if (!s) throw new Error('NEXTAUTH_SECRET (or AUTH_SECRET) must be set to use two-step login.');
  return s;
}

interface Step1Payload { email: string; exp: number }

export function signStep1Token(email: string): string {
  const payload: Step1Payload = { email: email.toLowerCase(), exp: Date.now() + TTL_MS };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHmac('sha256', secret()).update(body).digest('hex');
  return `${body}.${sig}`;
}

/** Returns the verified email, or null if the token is invalid/expired. */
export function verifyStep1Token(token: string): string | null {
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expected = createHmac('sha256', secret()).update(body).digest('hex');
  if (!safeEqual(sig, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Step1Payload;
    if (!payload.email || typeof payload.exp !== 'number' || payload.exp < Date.now()) return null;
    return payload.email;
  } catch {
    return null;
  }
}
