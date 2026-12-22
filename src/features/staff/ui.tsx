import Link from 'next/link';
import { StaffHelp } from '@/features/guide-me/Help';
import { WhatsNew } from '@/features/whats-new/WhatsNew';
import { Form } from '@/features/forms/Form';
import { staffDo } from '@/server/actions/staff';
import { Live } from './Live';
import { PortalMenu } from './PortalMenu';
import type { Staff } from '@/server/staff';
import { ROLE_WORDS } from '@/server/staff';

// The one portal shell for every staff role and for Admin. Admin sees the Admin section as well; every screen a
// role needs lives under /staff, so an upgrade to one is an upgrade for all of them.
export interface Overview { requests_new: number; requests_accepted: number; listings_review: number; listers_pending: number; leads_new: number; todos_open: number; alerts_unread: number; listings_live: number; accounts_7d: number; visitors_24h: number; owner_steps_open: number; perms?: Record<string, string> }
const N = ({ n }: { n: number }) => (n > 0 ? <span className="count">{n}</span> : null);
// each menu link's admin area (YP-18): an Admin's per-person "none" hides it; the database refuses it anyway
const AREA: Record<string, string> = { '/staff/requests': 'rentals', '/staff/unanswered': 'rentals', '/staff/sourcing': 'listings', '/staff/chat': 'rentals', '/staff/inbox': 'rentals', '/staff/live': 'rentals', '/staff/deposits': 'payments', '/staff/availability': 'listings', '/staff/book': 'rentals', '/staff/approvals': 'payments', '/staff/listings': 'listings', '/staff/listers': 'users',
  '/staff/money': 'payments', '/staff/wallet': 'payments', '/staff/currencies': 'payments', '/staff/accounting': 'payments', '/staff/companies': 'payments', '/staff/id-checks': 'users', '/staff/data-checks': 'users', '/staff/risk': 'users', '/staff/promos': 'content', '/staff/sales': 'payments', '/staff/reports': 'payments', '/staff/fees': 'payments', '/staff/sponsored': 'listings', '/staff/stores': 'listings', '/staff/plans': 'payments', '/staff/leads': 'users', '/staff/accounts': 'users', '/staff/privacy': 'users', '/staff/claims': 'rentals', '/staff/checklists': 'settings', '/staff/catalog': 'listings', '/staff/quotes': 'rentals', '/staff/pricing': 'settings', '/staff/collections': 'content',
  '/staff/visitors': 'users', '/staff/search-console': 'content', '/staff/scripts': 'content', '/admin/settings': 'settings', '/admin/lister-fields': 'settings', '/admin/categories': 'settings', '/admin/attributes': 'settings',
  '/admin/content': 'content', '/admin/rental-terms': 'settings', '/admin/terms': 'settings', '/staff/social': 'content', '/admin/checkout-steps': 'settings', '/admin/game': 'settings', '/admin/health': 'settings', '/admin/payouts': 'payments', '/admin/self-healing': 'settings', '/admin/reply-channels': 'settings', '/admin/lens': 'settings', '/admin/team': 'settings', '/admin/access': 'settings', '/admin/audit': 'settings' };
export function Shell({ staff, o, children }: { staff: Staff; o: Overview; children: React.ReactNode }) {
  const hidden = (href: string) => o.perms?.[AREA[href] ?? ''] === 'none';
  return (
    <>
      <header className="top"><div className="wrap" style={{ maxWidth: 'none' }}>
        <Link href="/staff" className="brand"><img src="/brand/ajar-mark.svg" alt="" width={34} height={34} /><img src="/brand/ajar-type.svg" alt="ajar" width={52} height={26} className="brand-type" /> <span className="badge">{staff.role === 'admin' ? 'Admin' : 'Staff'}</span></Link>
        <nav className="nav" aria-label="Session"><span className="small muted">{staff.name} · {ROLE_WORDS[staff.role] ?? staff.role}{staff.grace ? ' · sign-in service unreachable' : ''}</span><WhatsNew /><StaffHelp role={staff.role} /><Link href="/">Public site</Link><form method="post" action="/sso/logout" className="nav-form"><button type="submit">Sign out</button></form></nav>
      </div></header>
      <div className="portal">
        <PortalMenu>
          <Link href="/staff">Today</Link>
          {hidden('/staff/requests') ? null : <Link href="/staff/requests">Rent requests<N n={o.requests_new + o.requests_accepted} /></Link>}
          {hidden('/staff/unanswered') ? null : <Link href="/staff/unanswered">Unanswered</Link>}
          {hidden('/staff/chat') ? null : <Link href="/staff/chat">Live chat</Link>}
          {hidden('/staff/inbox') ? null : <Link href="/staff/inbox">Messages</Link>}
          {hidden('/staff/live') ? null : <Link href="/staff/live">Live</Link>}
          <Link href="/staff/tasks">Tasks<N n={o.todos_open} /></Link>
          {hidden('/staff/availability') ? null : <Link href="/staff/availability">Which items are free</Link>}
          {hidden('/staff/book') ? null : <Link href="/staff/book">Book it now</Link>}
          {(staff.role === 'admin' || staff.role === 'finance') && !hidden('/staff/approvals') ? <Link href="/staff/approvals">Approvals</Link> : null}
          {hidden('/staff/listings') ? null : <Link href="/staff/listings">Listings to review<N n={o.listings_review} /></Link>}
          {hidden('/staff/listers') ? null : <Link href="/staff/listers">Lister profiles<N n={o.listers_pending} /></Link>}
          {hidden('/staff/money') ? null : <Link href="/staff/money">Money</Link>}
          {hidden('/staff/deposits') || !['admin', 'finance', 'support', 'trust_safety'].includes(staff.role) ? null : <Link href="/staff/deposits">Deposits</Link>}
          {(staff.role === 'admin' || staff.role === 'finance') && !hidden('/staff/wallet') ? <Link href="/staff/wallet">Wallets</Link> : null}
          {['admin', 'finance', 'support'].includes(staff.role) && !hidden('/staff/sales') ? <Link href="/staff/sales">Sales</Link> : null}
          {(staff.role === 'admin' || staff.role === 'finance') && !hidden('/staff/currencies') ? <Link href="/staff/currencies">Currencies</Link> : null}
          {(staff.role === 'admin' || staff.role === 'finance') && !hidden('/staff/accounting') ? <Link href="/staff/accounting">Accounting</Link> : null}
          {['admin', 'finance', 'support'].includes(staff.role) && !hidden('/staff/companies') ? <Link href="/staff/companies">Business accounts</Link> : null}
          {['admin', 'trust_safety', 'support'].includes(staff.role) && !hidden('/staff/id-checks') ? <Link href="/staff/id-checks">ID checks</Link> : null}
          {['admin', 'trust_safety', 'support'].includes(staff.role) && !hidden('/staff/risk') ? <Link href="/staff/risk">Risk</Link> : null}
          {['admin', 'marketing', 'finance', 'support'].includes(staff.role) && !hidden('/staff/promos') ? <Link href="/staff/promos">Promo codes</Link> : null}
          {staff.role !== 'trust_safety' && !hidden('/staff/reports') ? <Link href="/staff/reports">Reports</Link> : null}
          <Link href="/staff/bug-reports">Bug reports</Link>
          {hidden('/staff/fees') ? null : <Link href="/staff/fees">Fees</Link>}
          {hidden('/staff/sponsored') ? null : <Link href="/staff/sponsored">Sponsored listings</Link>}
          {hidden('/staff/stores') ? null : <Link href="/staff/stores">Stores</Link>}
          {hidden('/staff/plans') ? null : <Link href="/staff/plans">Plans</Link>}
          {hidden('/staff/leads') ? null : <Link href="/staff/leads">Leads<N n={o.leads_new} /></Link>}
          {hidden('/staff/sourcing') ? null : <Link href="/staff/sourcing">Rental businesses</Link>}
          {hidden('/staff/social') || (staff.role !== 'admin' && staff.role !== 'marketing') ? null : <Link href="/staff/social">Social plan</Link>}
          {hidden('/staff/alerts') ? null : <Link href="/staff/alerts">Alerts<N n={o.alerts_unread} /></Link>}
          {hidden('/staff/accounts') ? null : <Link href="/staff/accounts">Accounts</Link>}
          {hidden('/staff/data-checks') ? null : <Link href="/staff/data-checks">Data checks</Link>}
          {hidden('/staff/privacy') ? null : <Link href="/staff/privacy">Privacy requests</Link>}
          {hidden('/staff/claims') ? null : <Link href="/staff/claims">Claims</Link>}
          {hidden('/staff/checklists') ? null : <Link href="/staff/checklists">Checklists</Link>}
          {hidden('/staff/catalog') ? null : <Link href="/staff/catalog">Catalog</Link>}
          {hidden('/staff/quotes') ? null : <Link href="/staff/quotes">Quote requests</Link>}
          {hidden('/staff/pricing') ? null : <Link href="/staff/pricing">Price rules</Link>}
          {hidden('/staff/collections') ? null : <Link href="/staff/collections">Collections</Link>}
          {hidden('/staff/visitors') ? null : <Link href="/staff/visitors">Visitors</Link>}
          {(staff.role === 'admin' || staff.role === 'marketing') && !hidden('/staff/search-console') ? <Link href="/staff/search-console">Search Console</Link> : null}
          {hidden('/staff/activity') ? null : <Link href="/staff/activity">Activity</Link>}
          {hidden('/staff/scripts') ? null : <Link href="/staff/scripts">Call helper</Link>}
          {hidden('/staff/guide') ? null : <Link href="/staff/guide">Guide</Link>}
          {hidden('/staff/checkins') || !['admin', 'support', 'trust_safety'].includes(staff.role) ? null : <Link href="/staff/checkins">Check-in visits</Link>}
          {hidden('/staff/onboarding') || !['admin', 'support', 'trust_safety'].includes(staff.role) ? null : <Link href="/staff/onboarding">Lister onboarding</Link>}
          {hidden('/staff/academy') ? null : <Link href="/staff/academy">Academy</Link>}
          {staff.role === 'admin' ? <>
            <h2>Admin</h2>
            <Link href="/admin">Setup<N n={o.owner_steps_open} /></Link>
            {hidden('/admin/settings') ? null : <Link href="/admin/settings">Settings</Link>}
            {hidden('/admin/lister-fields') ? null : <Link href="/admin/lister-fields">Lister form</Link>}
            {hidden('/admin/categories') ? null : <Link href="/admin/categories">Categories</Link>}
            {hidden('/admin/attributes') ? null : <Link href="/admin/attributes">Category details</Link>}
            {hidden('/admin/content') ? null : <Link href="/admin/content">Pages, blog and FAQ</Link>}
            {hidden('/admin/rental-terms') ? null : <Link href="/admin/rental-terms">Rental terms</Link>}
            {hidden('/admin/terms') ? null : <Link href="/admin/terms">Terms notices</Link>}
            {hidden('/admin/checkout-steps') ? null : <Link href="/admin/checkout-steps">Checkout steps</Link>}
            {hidden('/admin/game') ? null : <Link href="/admin/game">Prize game</Link>}
            {hidden('/admin/payouts') ? null : <Link href="/admin/payouts">Payouts</Link>}
            {hidden('/admin/health') ? null : <Link href="/admin/health">Site health</Link>}
            {hidden('/admin/self-healing') ? null : <Link href="/admin/self-healing">Self-healing</Link>}
            {hidden('/admin/reply-channels') ? null : <Link href="/admin/reply-channels">Reply channels</Link>}
            {hidden('/admin/lens') ? null : <Link href="/admin/lens">Lens</Link>}
            {hidden('/admin/team') ? null : <Link href="/admin/team">Team</Link>}
            {hidden('/admin/access') ? null : <Link href="/admin/access">Team access</Link>}
            {hidden('/admin/audit') ? null : <Link href="/admin/audit">Audit log</Link>}
            {hidden('/admin/academy') ? null : <Link href="/admin/academy">Academy setup</Link>}
            {hidden('/admin/deck') ? null : <Link href="/admin/deck">Investor deck</Link>}
            {hidden('/admin/investors') ? null : <Link href="/admin/investors">Investors</Link>}
          </> : null}
        </PortalMenu>
        <main id="main" className="main">{children}</main>
      </div>
      <Live />
    </>
  );
}
/** A staff action as a small form: hidden values, optional fields, one button. */
export function Do({ name, values = {}, label, variant = 'sm', done, confirm, children, guide }: { name: string; values?: Record<string, string>; label: string; variant?: string; done?: string; confirm?: string; children?: React.ReactNode; guide?: string }) {
  return (
    <Form action={staffDo} submit={label} variant={variant} className={children ? 'form' : ''} confirm={confirm} guide={guide}>
      <input type="hidden" name="_do" value={name} />{done ? <input type="hidden" name="_done" value={done} /> : null}
      {Object.entries(values).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {children}
    </Form>
  );
}
// a table wider than a phone scrolls sideways in its own region, which a keyboard can reach (tabIndex) and a screen reader names
export function Table({ head, rows, empty = 'Nothing here right now.', label = 'Table' }: { head: string[]; rows: React.ReactNode[][]; empty?: string; label?: string }) {
  if (!rows.length) return <p className="muted">{empty}</p>;
  return <div className="scroll" tabIndex={0} role="region" aria-label={label}><table className="tbl"><thead><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table></div>;
}
export const Contact = ({ p }: { p: { name: string; email: string; phone: string | null }; line?: string }) => (
  <span>{p.name}<br /><span className="small muted">{p.email}{p.phone ? <> · {p.phone}</> : null}</span></span>
);
