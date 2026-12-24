// The staff and Admin menu as the website's Shell shows it (src/features/staff/ui.tsx): which roles see which page.
import type { Overview } from '@/features/staff/ui';

type Line = [href: string, label: string, roles?: string[]];
const TS = ['admin', 'trust_safety', 'support'];
const FIN = ['admin', 'finance'];
const STAFF: Line[] = [
  ['/staff', 'Today'], ['/staff/requests', 'Rent requests'], ['/staff/unanswered', 'Unanswered'], ['/staff/chat', 'Live chat'], ['/staff/inbox', 'Messages'], ['/staff/live', 'Live'], ['/staff/tasks', 'Tasks'],
  ['/staff/availability', 'Which items are free'], ['/staff/book', 'Book it now'], ['/staff/approvals', 'Approvals', FIN], ['/staff/listings', 'Listings to review'], ['/staff/listers', 'Lister profiles'], ['/staff/money', 'Money', [...TS, 'finance']],
  ['/staff/deposits', 'Deposits', [...TS, 'finance']], ['/staff/wallet', 'Wallets', FIN], ['/staff/sales', 'Sales', [...FIN, 'support']], ['/staff/currencies', 'Currencies', FIN], ['/staff/accounting', 'Accounting', FIN],
  ['/staff/companies', 'Business accounts', [...FIN, 'support']], ['/staff/id-checks', 'ID checks', TS], ['/staff/risk', 'Risk', TS], ['/staff/promos', 'Promo codes', ['admin', 'marketing', 'finance', 'support']],
  ['/staff/reports', 'Reports', ['admin', 'support', 'finance', 'marketing']], ['/staff/bug-reports', 'Bug reports'], ['/staff/fees', 'Fees'], ['/staff/sponsored', 'Sponsored listings'], ['/staff/stores', 'Stores'], ['/staff/plans', 'Plans'],
  ['/staff/leads', 'Leads'], ['/staff/sourcing', 'Rental businesses'], ['/staff/social', 'Social plan', ['admin', 'marketing']], ['/staff/alerts', 'Alerts'], ['/staff/accounts', 'Accounts'], ['/staff/data-checks', 'Data checks'],
  ['/staff/privacy', 'Privacy requests'], ['/staff/claims', 'Claims'], ['/staff/checklists', 'Checklists'], ['/staff/catalog', 'Catalog'], ['/staff/quotes', 'Quote requests'], ['/staff/pricing', 'Price rules'], ['/staff/collections', 'Collections'],
  ['/staff/visitors', 'Visitors'], ['/staff/search-console', 'Search Console', ['admin', 'marketing']], ['/staff/activity', 'Activity'], ['/staff/scripts', 'Call helper'], ['/staff/guide', 'Guide'],
  ['/staff/checkins', 'Check-in visits', TS], ['/staff/onboarding', 'Lister onboarding', TS], ['/staff/academy', 'Academy']
];
const ADMIN: Line[] = [
  ['/admin', 'Setup'], ['/admin/settings', 'Settings'], ['/admin/lister-fields', 'Lister form'], ['/admin/categories', 'Categories'], ['/admin/attributes', 'Category details'], ['/admin/content', 'Pages, blog and FAQ'],
  ['/admin/rental-terms', 'Rental terms'], ['/admin/terms', 'Terms notices'], ['/admin/checkout-steps', 'Checkout steps'], ['/admin/game', 'Prize game'], ['/admin/payouts', 'Payouts'], ['/admin/health', 'Site health'],
  ['/admin/self-healing', 'Self-healing'], ['/admin/reply-channels', 'Reply channels'], ['/admin/lens', 'Lens'], ['/admin/team', 'Team'], ['/admin/access', 'Team access'], ['/admin/audit', 'Audit log'],
  ['/admin/academy', 'Academy setup'], ['/admin/deck', 'Investor deck'], ['/admin/investors', 'Investors']
];
export const menuFor = (role: string, admin: boolean): Line[] => (admin ? (role === 'admin' ? ADMIN : []) : STAFF.filter(([, , roles]) => !roles || roles.includes(role)));
/** The roles of a staff page, for the view that draws it. */
export const rolesOf = (href: string): string[] | undefined => STAFF.find(([h]) => h === href)?.[2];
export function badgeOf(href: string, o: Overview) {
  const n = ({ '/staff/requests': o.requests_new + o.requests_accepted, '/staff/tasks': o.todos_open, '/staff/listings': o.listings_review, '/staff/listers': o.listers_pending, '/staff/leads': o.leads_new, '/staff/alerts': o.alerts_unread, '/admin': o.owner_steps_open } as Record<string, number>)[href] ?? 0;
  return n > 0 ? { trailing: String(n) } : {};
}

/** The long staff menu under short headings, in the order of a working day. A page without a heading lands in "More", so a new line is never lost. */
const GROUPS: Array<[string, string[]]> = [
  ['Rentals', ['', 'requests', 'unanswered', 'live', 'tasks', 'alerts', 'availability', 'book', 'checkins', 'quotes']],
  ['People', ['chat', 'inbox', 'leads', 'accounts', 'listers', 'onboarding', 'companies', 'data-checks', 'privacy', 'sourcing', 'scripts']],
  ['Listings', ['listings', 'catalog', 'collections', 'checklists', 'pricing', 'stores']],
  ['Money', ['money', 'approvals', 'deposits', 'wallet', 'sales', 'accounting', 'currencies', 'fees', 'plans', 'sponsored', 'promos']],
  ['Safety', ['claims', 'id-checks', 'risk']],
  ['Growth', ['reports', 'visitors', 'search-console', 'social']]
];
export function inGroups<T extends { id: string }>(items: T[]): Array<{ t: 'list'; title: string; items: T[] }> {
  const key = (x: T) => x.id.replace(/^\/staff\/?/, ''), known = new Set(GROUPS.flatMap(([, k]) => k));
  return [...GROUPS.map(([title, keys]) => ({ t: 'list' as const, title, items: keys.flatMap((k) => items.filter((x) => key(x) === k)) })),
    { t: 'list' as const, title: 'More', items: items.filter((x) => !known.has(key(x))) }].filter((g) => g.items.length);
}
