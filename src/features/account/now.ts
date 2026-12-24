import { dayRange, money } from '../../lib/format.ts';

// What needs this person now, worked out from their own requests: the one next thing for each, most urgent first.
export interface Req { id: string; number: string; status: string; start_date: string; end_date: string; subtotal_cents: number; currency: string; title: string; other_first: string }
export interface Now { id: string; href: string; title: string; detail: string; action: string; rank: number; due: string }
const plus = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export function needsNow(received: Req[], sent: Req[], today: string): Now[] {
  const soon = plus(today, 1), out: Now[] = [];
  const add = (r: Req, rank: number, title: string, action: string, due = r.start_date) => out.push({ id: r.id, href: `/account/requests/${r.id}`, title, action, rank, due, detail: `${r.title}, ${dayRange(r.start_date, r.end_date)}, ${money(r.subtotal_cents, r.currency)}` });
  const when = (d: string) => (d < today ? 'overdue' : d === today ? 'today' : 'tomorrow');
  for (const r of received) {
    if (r.status === 'new') add(r, 1, `${r.other_first} wants to rent from you`, 'Answer');
    else if (r.status === 'confirmed' && r.start_date <= soon) add(r, 2, `Pickup ${when(r.start_date)}: ${r.other_first}`, 'Hand over');
    else if (r.status === 'active' && r.end_date <= soon) add(r, r.end_date < today ? 0 : 2, `Return ${when(r.end_date)}: ${r.other_first}`, 'Check it back', r.end_date);
  }
  for (const r of sent) {
    if (r.status === 'accepted') add(r, 1, `${r.other_first} said yes`, 'Sign and pay');
    else if (r.status === 'offered') add(r, 1, `${r.other_first} made you an offer`, 'See the offer');
    else if (r.status === 'needs_info') add(r, 1, `${r.other_first} asked you a question`, 'Reply');
    else if (r.status === 'confirmed' && r.start_date <= soon) add(r, 2, `Pickup ${when(r.start_date)} from ${r.other_first}`, 'See the details');
    else if (r.status === 'active' && r.end_date <= soon) add(r, r.end_date < today ? 0 : 2, `Return ${when(r.end_date)} to ${r.other_first}`, 'See the details', r.end_date);
  }
  return out.sort((a, b) => a.rank - b.rank || a.due.localeCompare(b.due));
}

export interface DataCheck { code: string; level: 'block' | 'warn'; title: string; body: string; fix_url: string; fix_label: string }
/** Two checks can ask for the same phone number (the account's own and the lister form's): the lister form's one stays, because it
 *  blocks. When the account has a phone (its own check is silent), the lister form's answer is that phone and is not asked for again. */
export function mergeChecks(all: DataCheck[]): DataCheck[] {
  const known = !all.some((c) => c.code === 'phone');
  const checks = all.flatMap((c) => {
    if (c.code !== 'lister_fields' || !known) return [c];
    const m = /^Still needed: ([^.]*)\./.exec(c.body); if (!m) return [c];
    const left = m[1]!.split(', ').filter((f) => !/\b(mobile|phone)\b/i.test(f));
    return left.length ? [{ ...c, body: c.body.replace(m[1]!, left.join(', ')) }] : [];
  });
  const lister = checks.some((c) => c.code === 'lister_fields' && /\b(mobile|phone)\b/i.test(c.body));
  return checks.filter((c) => !(lister && c.code === 'phone')).sort((a, b) => Number(b.level === 'block') - Number(a.level === 'block'));
}
