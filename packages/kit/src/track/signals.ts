// Visitor signals: browsing behaviour to a buying-intent score, and the live alert when a known visitor turns hot.
// Pure, so the same function scores in Node, in a worker and in SQL tests (sql/signals.sql.tmpl mirrors the weights).
// Weights are defaults; a business keeps its own in its settings table (prices, limits and wording an Admin may change
// are settings rows, not constants) and passes them in.

export interface SignalEvent { k: string; at: number; d?: Record<string, string>; /** the brand the visitor was looking at (shared line: scores are per brand) */ brand?: string }
export interface Weights { [kind: string]: number }
export const DEFAULT_WEIGHTS: Weights = {
  page_view: 1, browse: 2, search: 3, quote_seen: 12, step: 8, form_started: 15, form_abandoned: 10, pay_left: 20,
  contact_click: 25, cta_click: 6, chat_opened: 10, email_link_opened: 10, help_open: 4, friction: -3
};
/** Most one kind can add (a visitor reloading ten times is not ten times as keen). */
export const KIND_CAP = 3;
export const HOT_AT = 60, WARM_AT = 30;
/** Signals older than this stop counting; the rest decay linearly. */
export const WINDOW_MS = 7 * 86_400_000;

export type Level = 'cold' | 'warm' | 'hot';
export interface Score { score: number; level: Level; top: string[] }

export function intentScore(events: readonly SignalEvent[], now: number, w: Weights = DEFAULT_WEIGHTS): Score {
  const per = new Map<string, number>();
  let score = 0;
  for (const e of events) {
    const base = w[e.k];
    if (base === undefined) continue;
    const age = now - e.at;
    if (age < 0 || age > WINDOW_MS) continue;
    const n = (per.get(e.k) ?? 0) + 1;
    per.set(e.k, n);
    if (n > KIND_CAP) continue;
    score += base * (1 - age / WINDOW_MS / 2);   // half weight at the edge of the window
  }
  score = Math.max(0, Math.min(100, Math.round(score)));
  const top = [...per.keys()].filter((k) => (w[k] ?? 0) > 0).sort((a, b) => (w[b]! * Math.min(per.get(b)!, KIND_CAP)) - (w[a]! * Math.min(per.get(a)!, KIND_CAP))).slice(0, 3);
  return { score, level: score >= HOT_AT ? 'hot' : score >= WARM_AT ? 'warm' : 'cold', top };
}

/** An alert fires when a visitor crosses into hot, once; and again only after the score fell back to cold. */
export function hotAlertDue(prev: Level | null, next: Level, alreadyAlerted: boolean): boolean {
  if (next !== 'hot') return false;
  if (prev === 'hot') return false;
  return !alreadyAlerted || prev === 'cold';
}

/** On a shared line one visitor can browse several brands: score each brand on its own events (events without a brand
 *  count for `fallback`, the site they came from). The call pop-up shows the score of the brand it resolved. */
export function intentScoreByBrand(events: readonly SignalEvent[], now: number, fallback: string, w: Weights = DEFAULT_WEIGHTS): Record<string, Score> {
  const by = new Map<string, SignalEvent[]>();
  for (const e of events) { const b = e.brand ?? fallback; (by.get(b) ?? by.set(b, []).get(b)!).push(e); }
  return Object.fromEntries([...by].map(([b, ev]) => [b, intentScore(ev, now, w)]));
}
