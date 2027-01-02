import { KeepPlace } from '@almash/kit/ui/keep-place';
import { sayPhone } from '@/lib/format';
import { isValidElement, Suspense } from 'react';
import { PageSeen } from '@almash/kit/alerts/seen';
import { listData, type ListOptions, type SavedSorts } from '@almash/kit/list';
import '@almash/kit/list/list.css';
import { ListRows, ListTools, SortPrefs } from '@almash/kit/list/tools';
import { seeAlerts } from '@/server/actions/alert-seen';
import Link from 'next/link';
import { StaffHelp } from '@/features/guide-me/Help';
import { WhatsNew } from '@/features/whats-new/WhatsNew';
import { Form } from '@/features/forms/Form';
import { StaffSignOut, TrayMount } from '@/features/uploads/leave';
import { staffDo } from '@/server/actions/staff';
import { Live } from './Live';
import { PortalMenu } from './PortalMenu';
import type { Staff } from '@/server/staff';
import { AREA } from './areas';
import { DeskAlerts } from './DeskAlerts';
import { TableCards } from './TableCards';
import { countOf, menuFor, roleOpens, ROLE_NAME, type Counts } from './menu';
import type { Waiting } from './today';

// The one portal shell for every staff role and for Admin. The menu is one list by job (menu.ts); each role sees only its
// own desks, and every screen a role needs lives under /staff, so an upgrade to one is an upgrade for all of them.
export type Overview = Counts & Partial<Waiting> & { listings_live: number; accounts_7d: number; visitors_24h: number; perms?: Record<string, string> };
export const closedFor = (o: Pick<Overview, 'perms'>) => (href: string) => o.perms?.[AREA[href] ?? ''] === 'none';
export function Shell({ staff, o, sorts, children }: { staff: Staff; o: Overview; sorts: SavedSorts; children: React.ReactNode }) {
  const groups = menuFor(staff.role, closedFor(o)).map((g) => ({ title: g.title, desks: g.desks.map((d) => ({ href: d.href, label: d.label, words: d.words ?? '', n: countOf(d.href, o) })) }));
  const who = `${staff.name} · ${ROLE_NAME[staff.role] ?? staff.role}${staff.grace ? ' · sign-in service unreachable' : ''}`;
  const out = <><Link href="/">Public site</Link><StaffSignOut /></>;
  const waiting = o.alerts_unread + (roleOpens(staff.role, '/staff/chat') ? o.chats_unread ?? 0 : 0);
  return (
    <>
      <header className="top top-staff"><div className="wrap" style={{ maxWidth: 'none' }}>
        <Link href="/staff" className="brand"><img src="/brand/ajar-mark.svg" alt="" width={34} height={34} /><img src="/brand/ajar-type.svg" alt="ajar" width={52} height={26} className="brand-type" /> <span className="badge">{staff.role === 'admin' ? 'Admin' : 'Staff'}</span></Link>
        <nav className="nav" aria-label="Session"><span className="small muted top-wide">{who}</span><WhatsNew /><StaffHelp role={staff.role} /><span className="top-wide row">{out}</span></nav>
      </div></header>
      <div className="portal">
        <PortalMenu groups={groups}><p className="side-who small">{who}</p>{out}<DeskAlerts count={waiting} /></PortalMenu>
        <main id="main" className="main"><SortPrefs saved={sorts}>{children}</SortPrefs></main>
      </div>
      <TrayMount queue="staff" user={staff.id} /><KeepPlace /><Live /><TableCards /><Suspense fallback={null}><PageSeen seen={seeAlerts} unread={o.alerts_unread} /></Suspense>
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
/** Too long for half a phone card: the cell takes a line of its own (an email address, a sentence). */
const longCell = (w: string) => w.length > 24 || /\S{16,}/.test(w);
/** The words inside a cell, or null when a part of it is a component whose words are not known here. */
function wordsOf(n: React.ReactNode): string | null {
  if (n === null || n === undefined || typeof n === 'boolean') return '';
  if (typeof n === 'string' || typeof n === 'number') return String(n);
  if (Array.isArray(n)) { const all = n.map(wordsOf); return all.includes(null) ? null : all.join(''); }
  if (!isValidElement<{ children?: React.ReactNode }>(n) || (typeof n.type !== 'string' && typeof n.type !== 'object' && typeof n.type !== 'symbol')) return null;
  return wordsOf(n.props.children);
}
// On a phone each row becomes a card with the column names as labels (.tbl[data-cards] in ajar.css); a long cell or one with a
// button takes the whole width. On a wide screen it is a table, and one wider than the page scrolls in its own region, which a
// keyboard can reach (tabIndex) and a screen reader names. TableCards.tsx gives the kit's tables the same labels.
// The roles are written out because a phone draws the row as a card (display: grid), and a browser then drops them.
// A list of 8 rows or more can be searched, filtered and sorted (@almash/kit/list); `list` says what the columns do not.
export function Table({ head, rows, empty = 'Nothing here right now.', label = 'Table', list, ids }: { head: string[]; rows: React.ReactNode[][]; ids?: string[]; empty?: string; label?: string; list?: ListOptions }) {
  if (!rows.length) return <p className="muted">{empty}</p>;
  const drawn = rows.map((r, i) => <tr key={ids?.[i] ?? i} role="row">{r.map((c, j) => {
    const w = wordsOf(c);
    return <td key={j} role="cell" data-label={head[j] ?? ''} data-wide={j === 0 || w === null || longCell(w) ? '' : undefined} data-none={w === '' ? '' : undefined}>{c}</td>;
  })}</tr>);
  return <ListTools data={listData(drawn, head, { id: label === 'Table' ? undefined : label, ...list })}><div className="scroll" tabIndex={0} role="region" aria-label={label}><table className="tbl" data-cards role="table"><thead><tr role="row">{head.map((h, i) => <th key={i} scope="col" role="columnheader">{h}</th>)}</tr></thead><tbody><ListRows /></tbody></table></div></ListTools>;
}
/** `write`: the button that emails them, in place of the address. */
export const Contact = ({ p, write }: { p: { name: string; email: string; phone: string | null }; line?: string; write?: React.ReactNode }) => (
  <span>{p.name}{write ?? <br />}<span className="small muted">{write ? null : p.email}{p.phone ? <>{write ? '' : ' · '}{sayPhone(p.phone)}</> : null}</span></span>
);
