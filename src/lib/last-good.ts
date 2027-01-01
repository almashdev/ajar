// The last good answer of a public read that is made fresh each time (a listing, a search, a place page): kept in this
// process and shown when the database fails, or takes longer than `wait`, so a visitor reads a page a few minutes old
// instead of an error. Only for reads that are the same for every visitor. The kit's sharedRead is for the site-wide ones.
// The same question asked by many at once is one read. And one kind of question ("stock:", "feed:") holds at most LINES of the
// eight database lines: on Jan 1 2027 twelve visits to pages that each asked six heavy questions held them all, and the whole site waited.
const KEEP = 300, MAX_AGE_MS = 24 * 3600_000, LINES = 3;
const kept = new Map<string, { at: number; value: unknown }>(), running = new Map<string, Promise<unknown>>();
const lines = new Map<string, { busy: number; next: Array<() => void> }>();
async function inLine<T>(kind: string, load: () => Promise<T>): Promise<T> {
  const l = lines.get(kind) ?? { busy: 0, next: [] }; lines.set(kind, l);
  if (l.busy < LINES) l.busy++; else await new Promise<void>((go) => l.next.push(go)); // the one before hands its line on
  try { return await load(); } finally { const go = l.next.shift(); if (go) go(); else l.busy--; }
}
function once<T>(key: string, load: () => Promise<T>): Promise<T> {
  const now = running.get(key) as Promise<T> | undefined;
  if (now) return now;
  const p: Promise<T> = inLine(key.split(':')[0]!, load).finally(() => { if (running.get(key) === p) running.delete(key); });
  running.set(key, p);
  return p;
}
export async function lastGood<T>(key: string, load: () => Promise<T>, wait = 4000): Promise<T> {
  const old = kept.get(key);
  const fresh = once(key, load).then((value) => {
    kept.delete(key); kept.set(key, { at: Date.now(), value }); // newest last: the oldest goes first
    if (kept.size > KEEP) kept.delete(kept.keys().next().value!);
    return value;
  });
  if (!old || Date.now() - old.at > MAX_AGE_MS) return fresh;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<T>((r) => { timer = setTimeout(() => r(old.value as T), wait); });
  return Promise.race([fresh.catch(() => old.value as T), late]).finally(() => clearTimeout(timer));
}
/** What a business took off the site is not shown again from here, also not when the database fails. */
export const forgetGood = (): void => { kept.clear(); running.clear(); };
