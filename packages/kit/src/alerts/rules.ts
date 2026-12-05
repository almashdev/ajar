import type { AlertItem, AlertPrefs, AlertTier } from './types.ts';

// Where an alert goes (the staff Alerts feed, migration template alerts.sql.tmpl). Pure: the database function applies it.
//   urgent  : always reaches the person at once (push), even in quiet hours or focus, unless they turned the rule off
//   normal  : inbox now; push only outside quiet hours and focus; held until quiet hours end otherwise
//   digest  : never pushed, collected into the daily digest
export type Route = 'push' | 'inbox' | 'digest' | 'hold';

export function minuteOfDay(now: number, offsetMinutes: number): number {
  const d = new Date(now + offsetMinutes * 60_000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}
export function inQuietHours(p: Pick<AlertPrefs, 'quiet_on' | 'quiet_from' | 'quiet_until'>, minute: number): boolean {
  if (!p.quiet_on || p.quiet_from === p.quiet_until) return false;
  return p.quiet_from > p.quiet_until ? minute >= p.quiet_from || minute < p.quiet_until : minute >= p.quiet_from && minute < p.quiet_until;
}
export function routeAlert(tier: AlertTier, prefs: AlertPrefs, now: number, offsetMinutes: number): Route {
  if (tier === 'digest') return 'digest';
  if (tier === 'urgent') return 'push';
  const focus = prefs.focus_until !== null && Date.parse(prefs.focus_until) > now;
  return focus || inQuietHours(prefs, minuteOfDay(now, offsetMinutes)) ? 'hold' : 'push';
}

/** The feed: snoozed alerts leave until their time, urgent first, then newest. */
export function feed(items: readonly AlertItem[], filter: 'all' | 'unread' | 'urgent', now: number): AlertItem[] {
  const rank = (t: AlertTier) => (t === 'urgent' ? 0 : t === 'normal' ? 1 : 2);
  return items
    .filter((a) => !(a.snoozed_until && Date.parse(a.snoozed_until) > now))
    .filter((a) => (filter === 'unread' ? a.read_at === null : filter === 'urgent' ? a.tier === 'urgent' : true))
    .sort((a, b) => rank(a.tier) - rank(b.tier) || Date.parse(b.created_at) - Date.parse(a.created_at));
}

/** Alerts about the same thing collapse into one line ("3 new leads"): same group within the window. */
export function collapse(items: readonly AlertItem[]): Array<{ first: AlertItem; count: number }> {
  const by = new Map<string, { first: AlertItem; count: number }>();
  for (const a of items) { const k = `${a.group}|${a.read_at === null}`; const cur = by.get(k); if (cur) cur.count++; else by.set(k, { first: a, count: 1 }); }
  return [...by.values()];
}

// The owner's to-do list: what needs a person today, ranked. Overdue first, then due today, then by priority.
export interface TodoItem { id: string; title: string; due: string | null; priority: 1 | 2 | 3; done: boolean; snoozedUntil?: string | null }
export function todoOrder(items: readonly TodoItem[], now: number): TodoItem[] {
  const startOfDay = (t: number) => Math.floor(t / 86_400_000) * 86_400_000;
  const bucket = (i: TodoItem) => { if (!i.due) return 2; const d = Date.parse(i.due); return d < startOfDay(now) ? 0 : d < startOfDay(now) + 86_400_000 ? 1 : 2; };
  return items.filter((i) => !i.done && !(i.snoozedUntil && Date.parse(i.snoozedUntil) > now))
    .sort((a, b) => bucket(a) - bucket(b) || a.priority - b.priority || (a.due ?? '9').localeCompare(b.due ?? '9'));
}
