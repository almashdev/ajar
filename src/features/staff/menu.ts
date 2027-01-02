// The staff and Admin menu: one list for the website's sidebar and the phone app, grouped by job, with the roles that
// need each desk. The database holds the same rule for every read (app.door_role, 0132); menu.test.ts keeps them equal.
export type Role = 'admin' | 'support' | 'trust_safety' | 'finance' | 'marketing';
export interface Desk { href: string; label: string; roles?: Role[]; words?: string }
export interface Group { title: string; desks: Desk[] }
const S = 'support', T = 'trust_safety', F = 'finance', M = 'marketing';
// `roles` leaves out Admin, who opens everything; no `roles` means every staff member. `words` are other names people type.
export const MENU: Group[] = [
  { title: 'Now', desks: [
    { href: '/staff', label: 'Today', words: 'home start' }, { href: '/staff/tasks', label: 'Tasks', words: 'to do todo' }, { href: '/staff/alerts', label: 'Alerts', words: 'bell notifications' },
    { href: '/staff/inbox', label: 'Inbox', roles: [S, T, F, M], words: 'email chat form conversations history reply' },
    { href: '/staff/unanswered', label: 'Unanswered', roles: [S, T], words: 'waiting reply' }, { href: '/staff/chat', label: 'Live chat', roles: [S], words: 'website chat visitors' }, { href: '/staff/messages', label: 'Messages', roles: [S, T], words: 'renter lister conversations request' }
  ] },
  { title: 'Rentals', desks: [
    { href: '/staff/requests', label: 'Rent requests', roles: [S, T, F, M], words: 'bookings rentals AJ number' }, { href: '/staff/live', label: 'Pickups and returns', roles: [S, T], words: 'live late out now today' }, { href: '/staff/availability', label: 'Which items are available', roles: [S, T, M], words: 'availability calendar' },
    { href: '/staff/book', label: 'Book it now', roles: [S, M], words: 'hold days phone booking draft' }, { href: '/staff/quotes', label: 'Requests and quotes', roles: [S, M] }, { href: '/staff/checkins', label: 'Check-in visits', roles: [S, T] }
  ] },
  { title: 'Trust and Safety', desks: [
    { href: '/staff/claims', label: 'Claims', roles: [S, T, F], words: 'damage dispute charge' }, { href: '/staff/id-checks', label: 'ID checks', roles: [S, T], words: 'identity passport licence' }, { href: '/staff/risk', label: 'Risk', roles: [S, T], words: 'fraud flagged' },
    { href: '/staff/data-checks', label: 'Data checks', roles: [S, T, F], words: 'missing details' }, { href: '/staff/reviews', label: 'Reviews', roles: [S, T], words: 'questions stars rating hide' }, { href: '/staff/privacy', label: 'Privacy requests', roles: [S], words: 'export delete' }, { href: '/staff/checklists', label: 'Checklists', roles: [T], words: 'pickup return photos' }
  ] },
  { title: 'People and listings', desks: [
    { href: '/staff/documents', label: 'Documents to sign', words: 'signature esign pdf contract agreement waiver form' },
    { href: '/staff/accounts', label: 'Accounts', roles: [S, T, F], words: 'members renters suspend' }, { href: '/staff/listings', label: 'Listings to review', roles: [S, T, M], words: 'review approve items photos' }, { href: '/staff/listers', label: 'Lister profiles', roles: [S, T], words: 'approve owners' }, { href: '/staff/lister-documents', label: 'Lister documents', roles: [S, T], words: 'proof of ownership insurance papers expiry' }, { href: '/staff/onboarding', label: 'Lister onboarding', roles: [S, T], words: 'steps stuck' },
    { href: '/staff/catalog', label: 'Catalog', roles: [S, M], words: 'common items' }, { href: '/staff/stores', label: 'Stores', roles: [S, T, M], words: 'domain website' }, { href: '/staff/sourcing', label: 'Rental businesses', roles: [S, M], words: 'imported shops sourced' }, { href: '/staff/supplier-quotes', label: 'Supplier quotes', roles: [S, M], words: 'prices compare vendors sourcing' }
  ] },
  { title: 'Money', desks: [
    { href: '/staff/money', label: 'Money', roles: [S, T, F], words: 'payments payouts disputes refund' }, { href: '/staff/approvals', label: 'Refund approvals', roles: [F], words: 'refund ask' }, { href: '/admin/payouts', label: 'Payout approvals', roles: [], words: 'bank account payouts send' }, { href: '/staff/deposits', label: 'Deposits', roles: [S, T, F], words: 'hold release' },
    { href: '/staff/companies', label: 'Business accounts', roles: [S, F], words: 'company invoice' }, { href: '/staff/invoices', label: 'Invoices', roles: [F], words: 'bill pay link partner' }, { href: '/staff/statements', label: 'Lister statements', roles: [F], words: 'monthly earnings' }, { href: '/staff/expenses', label: 'Expenses', roles: [F], words: 'receipt subscription reimburse cost' }, { href: '/staff/sales', label: 'Sales', roles: [S, F], words: 'orders bought return' }, { href: '/staff/wallet', label: 'Wallets', roles: [F], words: 'credit gift' }, { href: '/staff/accounting', label: 'Accounting', roles: [F], words: 'ledger books trial balance GST HST' },
    { href: '/staff/reports', label: 'Reports', roles: [S, F, M], words: 'spreadsheet totals' }, { href: '/staff/fees', label: 'Fees', roles: [S, F], words: 'commission tax service fee' }, { href: '/staff/finders', label: 'Lead finders', roles: [F], words: 'fee referral bring listers' }, { href: '/staff/plans', label: 'Plans', roles: [F, M], words: 'subscription' }, { href: '/staff/currencies', label: 'Currencies', roles: [F], words: 'exchange rate USD' }
  ] },
  { title: 'Growth', desks: [
    { href: '/staff/leads', label: 'Leads', roles: [S, M], words: 'contact form enquiry' }, { href: '/staff/visitors', label: 'Visitors', roles: [S, M], words: 'traffic hot lens' }, { href: '/staff/promos', label: 'Promo codes', roles: [S, F, M], words: 'discount' }, { href: '/staff/sponsored', label: 'Sponsored listings', roles: [T, F, M], words: 'featured ads credit' },
    { href: '/staff/item-pages', label: 'Item catalogue', roles: [M], words: 'hide price popular items seo' }, { href: '/staff/page-refresh', label: 'Pages to refresh', roles: [M], words: 'stale rewrite content' },
    { href: '/staff/collections', label: 'Collections', roles: [M], words: 'home slides' }, { href: '/staff/pricing', label: 'Price rules', roles: [M], words: 'weekend season' }, { href: '/staff/social', label: 'Social plan', roles: [M], words: 'instagram posts' }, { href: '/staff/search-console', label: 'Search Console', roles: [M], words: 'google SEO' }
  ] },
  { title: 'Help', desks: [
    { href: '/staff/scripts', label: 'Call helper', words: 'phone script' }, { href: '/staff/guide', label: 'Guide', words: 'how to manual' }, { href: '/staff/academy', label: 'Academy', words: 'lessons quiz' }, { href: '/staff/activity', label: 'Activity', roles: [S, T, F], words: 'history' }, { href: '/staff/bug-reports', label: 'Bug reports' }, { href: '/staff/agents', label: 'Agents', words: 'ask automated helper' }
  ] },
  { title: 'Site setup', desks: [
    { href: '/admin', label: 'Setup', roles: [], words: 'owner steps' }, { href: '/admin/settings', label: 'Settings', roles: [], words: 'phone emails limits' }, { href: '/admin/content', label: 'Pages, blog and FAQ', roles: [], words: 'content' }, { href: '/admin/categories', label: 'Categories', roles: [] }, { href: '/admin/attributes', label: 'Category details', roles: [] },
    { href: '/admin/lister-fields', label: 'Lister form', roles: [] }, { href: '/admin/checkout-steps', label: 'Checkout steps', roles: [] }, { href: '/admin/rental-terms', label: 'Rental terms', roles: [], words: 'agreement contract' }, { href: '/admin/lister-terms', label: 'Program terms', roles: [], words: 'lister agreement contract sign' }, { href: '/admin/terms', label: 'Terms notices', roles: [] }, { href: '/admin/game', label: 'Prize game', roles: [] }
  ] },
  { title: 'Site health', desks: [
    { href: '/admin/health', label: 'Site health', roles: [], words: 'jobs errors' }, { href: '/admin/self-healing', label: 'Self-healing', roles: [], words: 'fixes' }, { href: '/admin/reply-channels', label: 'Reply channels', roles: [] }, { href: '/admin/agents', label: 'Agents setup', roles: [], words: 'switch on off instructions' }, { href: '/admin/lens', label: 'Lens', roles: [], words: 'heat map recordings' }, { href: '/admin/audit', label: 'Audit log', roles: [], words: 'who changed' }
  ] },
  { title: 'Team and investors', desks: [
    { href: '/admin/team', label: 'Team', roles: [], words: 'staff' }, { href: '/admin/access', label: 'Team access', roles: [], words: 'permissions roles' }, { href: '/admin/academy', label: 'Academy setup', roles: [] }, { href: '/admin/investors', label: 'Investors', roles: [] }, { href: '/admin/deck', label: 'Investor deck', roles: [] }
  ] }
];
export const ROLE_NAME: Record<string, string> = { admin: 'Admin', support: 'Support', trust_safety: 'Trust and Safety', finance: 'Finance', marketing: 'Marketing' };
const opens = (d: Desk, role: string) => role === 'admin' || !d.roles || (d.roles as string[]).includes(role);
/** The groups and desks a role sees; `closed` is what an Admin turned off for this one person. */
export const menuFor = (role: string, closed: (href: string) => boolean = () => false): Group[] =>
  MENU.map((g) => ({ title: g.title, desks: g.desks.filter((d) => opens(d, role) && !closed(d.href)) })).filter((g) => g.desks.length);
/** The desk a path belongs to: /staff/claims/<id> is Claims. */
export function deskOf(path: string): Desk | undefined {
  const all = MENU.flatMap((g) => g.desks).filter((d) => path === d.href || path.startsWith(`${d.href}/`));
  return all.sort((a, b) => b.href.length - a.href.length)[0];
}
export const roleOpens = (role: string, path: string): boolean => { const d = deskOf(path); return !d || opens(d, role); };
/** Every role of a desk, Admin included; undefined for a desk everyone opens. */
export const rolesOf = (href: string): string[] | undefined => { const r = deskOf(href)?.roles; return r && ['admin', ...r]; };
/** Why a desk is shut to someone, in plain words. */
export function shutWords(path: string, role: string): string {
  const d = deskOf(path);
  if (!d) return 'That page is not open to you. Ask an Admin if you need it.';
  if (opens(d, role)) return `${d.label} is turned off for you. Ask an Admin if you need it.`;
  const who = ['Admin', ...(d.roles ?? []).map((r) => ROLE_NAME[r]!)];
  return `${d.label} is for ${who.length > 1 ? `${who.slice(0, -1).join(', ')} and ${who.at(-1)}` : who[0]}. Ask an Admin if you need it.`;
}
/** The number beside a desk's name: things waiting there for this person, from the menu read. */
export interface Counts { requests_new: number; requests_accepted: number; listings_review: number; listers_pending: number; leads_new: number; todos_open: number; alerts_unread: number; owner_steps_open: number; claims_open?: number; ids_waiting?: number; chats_unread?: number; late?: number; refunds_waiting?: number; payouts_waiting?: number; privacy_open?: number; companies_waiting?: number; inbox_waiting?: number }
export function countOf(href: string, o: Counts): number {
  return ({ '/staff/requests': o.requests_new + o.requests_accepted, '/staff/tasks': o.todos_open, '/staff/listings': o.listings_review, '/staff/listers': o.listers_pending, '/staff/leads': o.leads_new, '/staff/alerts': o.alerts_unread, '/admin': o.owner_steps_open,
    '/staff/claims': o.claims_open, '/staff/id-checks': o.ids_waiting, '/staff/chat': o.chats_unread, '/staff/live': o.late, '/staff/approvals': o.refunds_waiting, '/admin/payouts': o.payouts_waiting, '/staff/privacy': o.privacy_open, '/staff/companies': o.companies_waiting, '/staff/inbox': o.inbox_waiting } as Record<string, number | undefined>)[href] ?? 0;
}
