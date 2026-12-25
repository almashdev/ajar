// The last good answer of a public read that is made fresh each time (a listing, a search, a place page): kept in this
// process and shown when the database fails, or takes longer than `wait`, so a visitor reads a page a few minutes old
// instead of an error. Only for reads that are the same for every visitor. The kit's sharedRead is for the site-wide ones.
const KEEP = 300, MAX_AGE_MS = 24 * 3600_000;
const kept = new Map<string, { at: number; value: unknown }>();
export async function lastGood<T>(key: string, load: () => Promise<T>, wait = 4000): Promise<T> {
  const old = kept.get(key);
  const fresh = load().then((value) => {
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
export const forgetGood = (): void => kept.clear();
