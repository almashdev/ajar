import { dayRange, money, when } from '@/lib/format';

// A change to a booked rental that waits for a yes (app.rental_proposal): the same words on the website, in the app and for our team.
type Side = 'renter' | 'lister';
export interface Proposal { id: string; by: Side | 'staff'; to: Side; start_date: string; end_date: string; old_start: string; old_end: string; note: string | null; status: string; expires_at: string; created_at: string; can_answer: boolean; can_withdraw: boolean;
  old_total_cents?: number | null; total_cents?: number | null; old_keep_cents?: number | null; keep_cents?: number | null }
export interface ChangeView { role: Side; currency: string; start_date: string; end_date: string; out: boolean; hourly: boolean; answer_hours: number; can_ask: boolean; list: Proposal[] }
export interface ChangePrice { currency: string; start_date: string; end_date: string; old_cents: number; new_cents: number }

const NAME: Record<string, string> = { renter: 'The renter', lister: 'The lister', staff: 'Our team' };
export const changeWho = (x: Proposal, me: Side | 'staff'): string => (x.by === me ? (me === 'staff' ? `We asked the ${x.to}` : `You asked the ${x.to}`) : `${NAME[x.by]} asks ${x.to === me ? 'you' : `the ${x.to}`}`);
export const changeState = (x: Proposal): string => ({ open: `waiting for an answer until ${when(x.expires_at)}`, accepted: 'agreed', declined: 'not agreed', withdrawn: 'taken back', expired: 'nobody answered in time', ended: 'the rental changed since' } as Record<string, string>)[x.status] ?? x.status;
const moved = (x: Proposal) => x.old_start !== x.start_date || x.old_end !== x.end_date;
export const changeDays = (x: Proposal): string => (moved(x) ? `${dayRange(x.old_start, x.old_end)} becomes ${dayRange(x.start_date, x.end_date)}` : `The same days, ${dayRange(x.start_date, x.end_date)}`);
/** What it does to the money, in the eyes of the person who reads it; our team reads both. */
export function changeMoney(x: Proposal, currency: string): string {
  const pair = (a: number | null | undefined, b: number | null | undefined, label: string) => (a == null || b == null ? [] : [a === b ? `${label} ${money(b, currency)}, as before` : `${label} ${money(b, currency)} (now ${money(a, currency)})`]);
  return [...pair(x.old_total_cents, x.total_cents, 'total'), ...pair(x.old_keep_cents, x.keep_cents, x.old_total_cents == null ? 'you keep' : 'the lister keeps')].join(', ');
}
/** What a yes does, before it is pressed. */
export const changeYes = (x: Proposal): string => (x.old_total_cents == null || x.total_cents == null ? 'Nothing changes until you answer.'
  : x.total_cents > x.old_total_cents ? 'The difference then shows under Still to pay. Nothing is charged by itself.' : x.total_cents < x.old_total_cents ? 'Our team checks the refund for the difference before it is sent.' : 'There is nothing more to pay.');
/** The price of other days, before anything is asked. */
export const priceWords = (p: ChangePrice, role: Side): string => `${dayRange(p.start_date, p.end_date)}: ${role === 'renter' ? 'the new total is' : 'you would keep'} ${money(p.new_cents, p.currency)}${p.new_cents === p.old_cents ? ', as now.' : ` (now ${money(p.old_cents, p.currency)}).`}`;
export const changeAsk = (v: ChangeView): string => (v.role === 'renter' ? 'Ask for other days' : 'Ask for other days or another price');
export const changeLead = (v: ChangeView): string => `The ${v.role === 'renter' ? 'lister' : 'renter'} has up to ${v.answer_hours} hours to say yes or no. Until then the rental stays as it is.`;
