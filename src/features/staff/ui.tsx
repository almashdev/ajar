import Link from 'next/link';
import { Form } from '@/features/forms/Form';
import { staffDo } from '@/server/actions/staff';
import { Live } from './Live';
import { PortalMenu } from './PortalMenu';
import type { Staff } from '@/server/staff';
import { ROLE_WORDS } from '@/server/staff';

// The one portal shell for every staff role and for Admin. Admin sees the Admin section as well; every screen a
// role needs lives under /staff, so an upgrade to one is an upgrade for all of them.
export interface Overview { requests_new: number; requests_accepted: number; listings_review: number; listers_pending: number; leads_new: number; todos_open: number; alerts_unread: number; listings_live: number; accounts_7d: number; visitors_24h: number; owner_steps_open: number }
const N = ({ n }: { n: number }) => (n > 0 ? <span className="count">{n}</span> : null);
export function Shell({ staff, o, children }: { staff: Staff; o: Overview; children: React.ReactNode }) {
  return (
    <>
      <header className="top"><div className="wrap" style={{ maxWidth: 'none' }}>
        <Link href="/staff" className="brand"><img src="/brand/ajar-mark.svg" alt="" width={34} height={34} />ajar <span className="badge">{staff.role === 'admin' ? 'Admin' : 'Staff'}</span></Link>
        <nav className="nav" aria-label="Session"><span className="small muted">{staff.name} · {ROLE_WORDS[staff.role] ?? staff.role}{staff.grace ? ' · sign-in service unreachable' : ''}</span><Link href="/">Public site</Link><form method="post" action="/sso/logout" className="nav-form"><button type="submit">Sign out</button></form></nav>
      </div></header>
      <div className="portal">
        <PortalMenu>
          <Link href="/staff">Today</Link>
          <Link href="/staff/requests">Rent requests<N n={o.requests_new + o.requests_accepted} /></Link>
          <Link href="/staff/availability">Which items are free</Link>
          <Link href="/staff/book">Book it now</Link>
          {staff.role === 'admin' || staff.role === 'finance' ? <Link href="/staff/approvals">Approvals</Link> : null}
          <Link href="/staff/listings">Listings to review<N n={o.listings_review} /></Link>
          <Link href="/staff/listers">Lister profiles<N n={o.listers_pending} /></Link>
          <Link href="/staff/money">Money</Link>
          <Link href="/staff/fees">Fees</Link>
          <Link href="/staff/sponsored">Sponsored listings</Link>
          <Link href="/staff/stores">Stores</Link>
          <Link href="/staff/plans">Plans</Link>
          <Link href="/staff/leads">Leads<N n={o.leads_new} /></Link>
          <Link href="/staff/alerts">Alerts<N n={o.alerts_unread} /></Link>
          <Link href="/staff/accounts">Accounts</Link>
          <Link href="/staff/visitors">Visitors</Link>
          {staff.role === 'admin' || staff.role === 'marketing' ? <Link href="/staff/search-console">Search Console</Link> : null}
          <Link href="/staff/activity">Activity</Link>
          <Link href="/staff/scripts">Call helper</Link>
          <Link href="/staff/guide">Guide</Link>
          <Link href="/staff/academy">Academy</Link>
          {staff.role === 'admin' ? <>
            <h2>Admin</h2>
            <Link href="/admin">Setup<N n={o.owner_steps_open} /></Link>
            <Link href="/admin/settings">Settings</Link>
            <Link href="/admin/lister-fields">Lister form</Link>
            <Link href="/admin/categories">Categories</Link>
            <Link href="/admin/attributes">Category details</Link>
            <Link href="/admin/content">Pages, blog and FAQ</Link>
            <Link href="/admin/rental-terms">Rental terms</Link>
            <Link href="/admin/game">Prize game</Link>
            <Link href="/admin/health">Site health</Link>
            <Link href="/admin/team">Team</Link>
            <Link href="/admin/audit">Audit log</Link>
            <Link href="/admin/academy">Academy setup</Link>
            <Link href="/admin/deck">Investor deck</Link>
          </> : null}
        </PortalMenu>
        <main id="main" className="main">{children}</main>
      </div>
      <Live />
    </>
  );
}
/** A staff action as a small form: hidden values, optional fields, one button. */
export function Do({ name, values = {}, label, variant = 'sm', done, confirm, children }: { name: string; values?: Record<string, string>; label: string; variant?: string; done?: string; confirm?: string; children?: React.ReactNode }) {
  return (
    <Form action={staffDo} submit={label} variant={variant} className={children ? 'form' : ''} confirm={confirm}>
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
