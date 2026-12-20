/**
 * Timezone helpers (no dependencies). A "local" value is the `YYYY-MM-DDTHH:mm` string
 * used by <input type="datetime-local">, interpreted in an IANA timezone.
 */

/** Offset of `tz` from UTC at instant `date`, in milliseconds (positive east of UTC). */
export function tzOffsetMs(date: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'));
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

/** Converts a wall-clock time in `tz` to a UTC Date. Returns null for malformed input. */
export function zonedLocalToUtc(local: string, tz: string): Date | null {
  const m = LOCAL_RE.exec(local);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map((x) => Number(x ?? 0));
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return null;
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  // Two passes handle instants near DST transitions.
  let utc = guess - tzOffsetMs(new Date(guess), tz);
  utc = guess - tzOffsetMs(new Date(utc), tz);
  return new Date(utc);
}

/** Formats a UTC instant as a `YYYY-MM-DDTHH:mm` wall-clock string in `tz`. */
export function utcToZonedLocal(date: Date | string, tz: string): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  const shifted = new Date(d.getTime() + tzOffsetMs(d, tz));
  return shifted.toISOString().slice(0, 16);
}

/** Human-readable date/time in `tz`, e.g. "19 Dec 2026, 14:30". */
export function formatInTz(date: Date | string | null | undefined, tz: string): string {
  if (!date) return '—';
  const d = typeof date === 'string' ? new Date(date) : date;
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: tz, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(d);
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
