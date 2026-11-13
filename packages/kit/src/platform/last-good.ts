// A page that loads data keeps its last good copy: when the fresh read fails, the screen shows the previous data with
// "as of 10:42" instead of an error page. The staff portal and the hub both use it (spec 7: envelope.as_of).
export interface Snapshot<T> { data: T; asOf: number }
export class LastGood<T> {
  private s = new Map<string, Snapshot<T>>();
  private readonly maxAgeMs: number;
  constructor(maxAgeMs = 24 * 3600_000) { this.maxAgeMs = maxAgeMs; }
  async get(key: string, fresh: () => Promise<T>, now = Date.now()): Promise<{ data: T; asOf: number; stale: boolean } | null> {
    try { const data = await fresh(); this.s.set(key, { data, asOf: now }); return { data, asOf: now, stale: false }; }
    catch {
      const old = this.s.get(key);
      return old && now - old.asOf <= this.maxAgeMs ? { ...old, stale: true } : null;
    }
  }
}
