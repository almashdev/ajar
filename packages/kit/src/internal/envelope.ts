// Conventions of the v1 contract (spec 7.2): JSON envelope, snake_case error codes, integer cents, ISO UTC times,
// opaque string ids, keyset paging with ?limit= (default 50, max 200) and ?cursor=.

export const CONTRACT = 'v1';
export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 200;

export interface Envelope<T> { data: T; next_cursor: string | null; as_of: string }
export interface ApiError { error: { code: string; message: string } }
export type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 422 | 429 | 503;

export const envelope = <T>(data: T, nextCursor: string | null = null, now = new Date()): Envelope<T> => ({ data, next_cursor: nextCursor, as_of: now.toISOString() });
export const apiError = (code: string, message: string): ApiError => ({ error: { code, message } });

export function parseLimit(raw: string | null | undefined): number {
  const n = Number(raw);
  if (!raw || !Number.isInteger(n) || n < 1) return DEFAULT_LIMIT;
  return Math.min(n, MAX_LIMIT);
}

/** Cursors are opaque to callers: base64url JSON of the last row's sort key. */
export function encodeCursor(v: unknown): string { return Buffer.from(JSON.stringify(v)).toString('base64url'); }
export function decodeCursor<T = unknown>(raw: string | null | undefined): T | null {
  if (!raw || raw.length > 512) return null;
  try { return JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as T; } catch { return null; }
}

/** Fetch limit+1 rows, then page: the extra row only says there is more. */
export function page<T>(rows: readonly T[], limit: number, cursorOf: (last: T) => unknown): { rows: T[]; next: string | null } {
  if (rows.length <= limit) return { rows: [...rows], next: null };
  const keep = rows.slice(0, limit);
  return { rows: keep, next: encodeCursor(cursorOf(keep[keep.length - 1]!)) };
}

/** Contact details are not allowed in summary or title fields (spec 7.2). */
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const PHONE = /(?:\+?\d[\s().-]?){9,}/;
export function plainSentence(s: string): boolean { return !EMAIL.test(s) && !PHONE.test(s); }
