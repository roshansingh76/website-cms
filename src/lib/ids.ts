import { z } from 'zod';

export const PositiveSafeInt = z.coerce.number().int().positive().safe();

export function parsePositiveSafeInteger(value: unknown): number | null {
  const parsed = PositiveSafeInt.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function parseStringId(value: unknown): string | null {
  if (typeof value === 'string' && value.length > 0) return value;
  if (typeof value === 'number' && !isNaN(value)) return String(value);
  return null;
}

/** Converts a SessionUser string id (or any numeric string) back to an integer for Prisma queries. */
export function toNumericId(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return value;
  const n = parseInt(value, 10);
  return isNaN(n) ? null : n;
}
