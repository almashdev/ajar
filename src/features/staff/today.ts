// What waits for this person now, most urgent first: one list for the Today page on the website and in the phone app. Each line
// belongs to the roles that do the work (Admin sees all), and opens the desk already on the ones that wait. The numbers come
// from the overview read (app.d_overview, 0132), which counts by the same rules as the desks.
import { roleOpens } from './menu.ts';

export interface Waiting { late: number; pickups: number; returns_today: number; claims_open: number; claims_collect: number; ids_waiting: number; chats_waiting: number; messages_waiting: number; privacy_open: number; companies_waiting: number; refunds_waiting: number; deposits_ready: number; disputes_open: number; payouts_waiting: number;
  requests_new: number; requests_accepted: number; listings_review: number; listers_pending: number; leads_new: number; alerts_unread: number }
export interface NowLine { id: string; n: number; label: string; hint: string; href: string; urgent: boolean }
const S = 'support', T = 'trust_safety', F = 'finance', M = 'marketing';
type Rule = [id: string, roles: string[], one: string, many: string, hint: string, href: string, urgent?: boolean];
const RULES: Rule[] = [
  ['chats_waiting', [S], 'person waiting in live chat', 'people waiting in live chat', 'Answer from Live chat.', '/staff/chat', true],
  ['late', [S, T], 'rental not back on time', 'rentals not back on time', 'Call the renter, then mark it returned.', '/staff/live', true],
  ['disputes_open', [F], 'card dispute to answer', 'card disputes to answer', 'Each has a last day for proof.', '/staff/money#disputes', true],
  ['requests_new', [S], 'rent request waiting for an answer', 'rent requests waiting for an answer', 'The lister was asked. Step in when it takes long.', '/staff/requests?status=waiting', true],
  ['messages_waiting', [S], 'message with no answer for an hour', 'messages with no answer for an hour', 'Longest wait first.', '/staff/unanswered', true],
  ['refunds_waiting', [], 'refund to approve', 'refunds to approve', 'Above the Finance limit.', '/staff/approvals'],
  ['payouts_waiting', [], 'payout or bank account to approve', 'payouts or bank accounts to approve', 'Nothing is sent without you.', '/admin/payouts'],
  ['ids_waiting', [T], 'ID to check', 'IDs to check', 'The renter cannot book until you decide.', '/staff/id-checks'],
  ['claims_decide', [T], 'claim to decide', 'claims to decide', 'The deposit hold waits for you.', '/staff/claims'],
  ['claims_collect', [F], 'approved claim to collect', 'approved claims to collect', 'Collect from the deposit hold.', '/staff/claims'],
  ['deposits_ready', [F], 'deposit to release', 'deposits to release', 'The item is back and nothing is open.', '/staff/deposits'],
  ['requests_accepted', [S], 'accepted request to confirm', 'accepted requests to confirm', 'The lister said yes.', '/staff/requests?status=accepted'],
  ['pickups', [S], 'pickup today or tomorrow', 'pickups today and tomorrow', 'See who meets whom.', '/staff/live'],
  ['returns_today', [S], 'return due today', 'returns due today', 'See who meets whom.', '/staff/live'],
  ['listings_review', [S, T], 'listing to review', 'listings to review', 'Check photos, words and price.', '/staff/listings?status=review'],
  ['listers_pending', [S, T], 'lister to approve', 'listers to approve', 'Their listings wait too.', '/staff/listers'],
  ['leads_new', [S, M], 'new lead', 'new leads', 'Take it, then answer.', '/staff/leads?status=new'],
  ['privacy_open', [S], 'privacy request', 'privacy requests', 'The law gives 30 days.', '/staff/privacy'],
  ['companies_waiting', [F], 'business account to approve', 'business accounts to approve', 'Check the company, then set terms.', '/staff/companies'],
  ['alerts_unread', [S, T, F, M], 'unread alert', 'unread alerts', 'Mark them read when done.', '/staff/alerts']
];
export function nowLines(role: string, o: Partial<Waiting>, closed: (href: string) => boolean = () => false): NowLine[] {
  const count: Record<string, number | undefined> = { ...o, claims_decide: (o.claims_open ?? 0) - (o.claims_collect ?? 0) };
  return RULES.filter(([, roles, , , , href]) => { const path = href.replace(/[?#].*$/, ''); return (role === 'admin' || roles.includes(role)) && roleOpens(role, path) && !closed(path); })
    .map(([id, , one, many, hint, href, urgent]) => { const n = count[id] ?? 0; return { id, n, label: n === 1 ? one : many, hint, href, urgent: !!urgent }; }).filter((l) => l.n > 0);
}
/** The to-dos that are this person's: their role's, their own, and those for anyone. The rest an Admin sees apart. */
export const isMine = (t: { role: string | null; assignee_id?: string | null }, s: { id: string; role: string }) => (t.assignee_id ? t.assignee_id === s.id : t.role === null || t.role === s.role);
