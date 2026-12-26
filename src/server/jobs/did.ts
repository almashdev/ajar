// How much a job did in one run (0228): the counts it reports, added up. What waits or is only looked at is no work.
const NOT_WORK = new Set(['held', 'problems', 'failed', 'unread', 'skipped', 'waiting', 'due', 'left', 'none_left']);
export function didOf(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? Math.trunc(v) : 0;
  if (typeof v === 'string') return Number(/^(\d+)\b/.exec(v)?.[1] ?? 0);
  if (Array.isArray(v)) return v.length;
  if (v && typeof v === 'object') return Object.entries(v).reduce((n, [k, x]) => n + (NOT_WORK.has(k) || typeof x === 'string' ? 0 : didOf(x)), 0);
  return 0;
}
