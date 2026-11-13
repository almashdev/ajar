// Live updates without websockets: a screen names the topics it shows ("orders", "chat:42") and asks "anything new?"
// with the version it last saw (poll.ts decides how often). The server keeps one counter per topic; a write bumps it.
// This is the in-memory reference used by tests and single-process development; production keeps the counters in the
// database (live_topic table, live.sql.tmpl) so every instance agrees.
export const topic = (...parts: Array<string | number>): string => parts.map((p) => String(p).toLowerCase().replace(/[^a-z0-9_.-]+/g, '-')).join(':');

export class LiveTopics {
  private v = new Map<string, number>();
  bump(...topics: string[]): void { for (const t of topics) this.v.set(t, (this.v.get(t) ?? 0) + 1); }
  version(t: string): number { return this.v.get(t) ?? 0; }
  /** The topics whose version differs from what the screen has. An empty list means keep the page as it is. */
  changed(seen: Record<string, number>): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [t, n] of Object.entries(seen)) if (this.version(t) !== n) out[t] = this.version(t);
    return out;
  }
}
