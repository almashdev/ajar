import Link from 'next/link';
import { AppleRelayNote } from '@almash/kit/forms/relay-note';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { day, dayRange, money } from '@/lib/format';
import { requireAccount } from '@/server/account';
import { Form } from '@/features/forms/Form';
import { companyInvite, companyList, companyMember, companySave } from '@/server/actions/company';

// Business accounts (YP-42): one page for the company's profile, its team and roles, the team's shared list of
// listings, the rentals waiting for the next invoice and the invoices. Owners change things; bookers rent on the
// invoice and share listings; viewers read.
export const metadata = privateMeta('My business account');
interface C { id: string; name: string; legal_name: string | null; tax_number: string | null; address: string | null; billing_email: string; net_days: number; credit_limit_cents: number; open_cents: number; status: 'pending' | 'approved' | 'on_hold' | 'closed' }
interface D { on: boolean; company: C | null; role?: 'owner' | 'booker' | 'viewer'; net_days?: number;
  members?: Array<{ account_id: string; name: string; email: string; role: string; since: string }>; invites: Array<{ id?: string; email?: string; role: string; company?: string; expires_at?: string }>;
  shared?: Array<{ id: string; slug: string; title: string; note: string | null; added_by: string | null }>;
  to_invoice?: Array<{ id: string; number: string; title: string; start_date: string; end_date: string; total_cents: number; currency: string; booked_by: string }>;
  invoices?: Array<{ id: string; number: string; issued_at: string; due_on: string; total_cents: number; currency: string; status: string; paid_at: string | null; overdue: boolean }> }
const STATUS: Record<string, string> = { pending: 'Waiting for approval', approved: 'Approved: rent on invoice', on_hold: 'On hold until an overdue invoice is paid', closed: 'Closed' };
const ROLE: Record<string, string> = { owner: 'Owner', booker: 'Booker', viewer: 'Viewer' };
function Profile({ c }: { c?: C }) {
  return (<>
    <div className="row"><label className="field"><span>Company name</span><input name="name" required minLength={2} maxLength={120} defaultValue={c?.name ?? ''} /></label>
      <label className="field"><span>Legal name (on invoices)</span><input name="legal_name" maxLength={200} defaultValue={c?.legal_name ?? ''} /></label></div>
    <div className="row"><label className="field"><span>GST/HST or tax number</span><input name="tax_number" maxLength={40} defaultValue={c?.tax_number ?? ''} placeholder="123456789 RT0001" /></label>
      <label className="field"><span>Email for invoices</span><input id="co-billing-email" name="billing_email" type="email" maxLength={200} defaultValue={c?.billing_email ?? ''} /></label><AppleRelayNote inputId="co-billing-email" /></div>
    <label className="field"><span>Billing address</span><input name="address" maxLength={300} defaultValue={c?.address ?? ''} /></label>
  </>);
}
export default async function Company() {
  const a = await requireAccount('/account/company');
  const d = await api<D>('company_get', { account_id: a.id });
  const c = d.company;
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>My business account</h1>
      {!c ? <>
        <p>Rent for your company on one monthly invoice: everything your team books in a month comes on one invoice on the 1st, with your tax number, due in {d.net_days ?? 30} days. Add your team, give each person a role and keep a shared list of what you rent often.</p>
        {d.invites.length ? <p className="note">You have an invite from {d.invites.map((i) => i.company).join(', ')}. Open the link in the invite email to join.</p> : null}
        {d.on ? <details className="card" open><summary>Start a business account</summary>
          <Form action={companySave} submit="Send for approval" testId="company-new" className="stack"><Profile /></Form>
          <p className="small muted">We check the company and set its credit limit, usually within a business day. You become its owner.</p></details>
          : <p className="muted">Business accounts are switched off for now.</p>}
      </> : <>
        <dl className="kv" data-testid="company-facts"><dt>Company</dt><dd>{c.name}{c.legal_name ? ` (${c.legal_name})` : ''}</dd><dt>State</dt><dd>{STATUS[c.status] ?? c.status}</dd>
          <dt>Your role</dt><dd>{ROLE[d.role ?? ''] ?? d.role}</dd>{c.tax_number ? <><dt>Tax number</dt><dd>{c.tax_number}</dd></> : null}
          {c.status === 'approved' || c.status === 'on_hold' ? <><dt>Terms</dt><dd>Net {c.net_days} days, credit limit {money(c.credit_limit_cents)}, {money(c.open_cents)} unpaid now</dd></> : null}</dl>
        {d.role === 'owner' ? <details className="card"><summary>Company profile</summary><Form action={companySave} submit="Save" className="stack"><Profile c={c} /></Form></details> : null}
        <h2>Team</h2>
        <ul className="stack">{(d.members ?? []).map((m) => <li key={m.account_id} className="row card" data-testid="company-member"><span><strong>{m.name}</strong> {m.email}, {ROLE[m.role]}</span>
          {d.role === 'owner' && m.account_id !== a.id ? <Form action={companyMember} submit="Change role" variant="ghost sm" className="row"><input type="hidden" name="member_id" value={m.account_id} />
            <label className="field"><span>Role</span><select name="action" defaultValue={m.role}><option value="owner">Owner</option><option value="booker">Booker</option><option value="viewer">Viewer</option><option value="remove">Remove from the team</option></select></label></Form> : null}</li>)}</ul>
        <p className="small muted">Owners run the team, the profile and the invoices. Bookers rent on the invoice and share listings. Viewers see the rentals, the list and the invoices.</p>
        {d.role === 'owner' ? <details className="card"><summary>Invite someone</summary>
          <Form action={companyInvite} submit="Send the invite" testId="company-invite" className="row"><label className="field"><span>Their email</span><input name="email" type="email" required maxLength={200} /></label>
            <label className="field"><span>Role</span><select name="role" defaultValue="booker"><option value="booker">Booker</option><option value="viewer">Viewer</option><option value="owner">Owner</option></select></label></Form>
          {d.invites.length ? <ul className="small">{d.invites.map((i) => <li key={i.id} className="row">{i.email} ({ROLE[i.role]}), until {day(i.expires_at)}
            <Form action={companyMember} submit="Cancel" variant="ghost sm" className=""><input type="hidden" name="action" value="cancel_invite" /><input type="hidden" name="invite_id" value={i.id} /></Form></li>)}</ul> : null}</details> : null}
        <h2>Our shared list</h2>
        {d.shared?.length ? <ul className="stack">{d.shared.map((l) => <li key={l.id} className="row"><Link href={`/listing/${l.slug}`}>{l.title}</Link>{l.note ? <span className="small muted">{l.note}</span> : null}
          {l.added_by ? <span className="small muted">added by {l.added_by}</span> : null}
          {d.role !== 'viewer' ? <Form action={companyList} submit="Take off" variant="ghost sm" className=""><input type="hidden" name="listing_id" value={l.id} /><input type="hidden" name="on" value="false" /></Form> : null}</li>)}</ul>
          : <p className="muted">Nothing shared yet. Use &ldquo;Add to my team&rsquo;s list&rdquo; on any listing.</p>}
        <h2>On the next invoice</h2>
        {d.to_invoice?.length ? <table className="table small"><thead><tr><th scope="col">Rental</th><th scope="col">Item</th><th scope="col">Days</th><th scope="col">Booked by</th><th scope="col">Total</th></tr></thead>
          <tbody>{d.to_invoice.map((q) => <tr key={q.id}><td>{q.number}</td><td>{q.title}</td><td>{dayRange(q.start_date, q.end_date)}</td><td>{q.booked_by}</td><td>{money(q.total_cents, q.currency)}</td></tr>)}</tbody></table>
          : <p className="muted">Nothing booked on invoice since the last one.</p>}
        <h2>Invoices</h2>
        {d.invoices?.length ? <table className="table small" data-testid="company-invoices"><thead><tr><th scope="col">Invoice</th><th scope="col">Issued</th><th scope="col">Due</th><th scope="col">Total</th><th scope="col">State</th></tr></thead>
          <tbody>{d.invoices.map((i) => <tr key={i.id}><td><Link href={`/account/company/invoices/${i.id}`}>{i.number}</Link></td><td>{day(i.issued_at)}</td><td>{day(i.due_on)}</td><td>{money(i.total_cents, i.currency)}</td>
            <td>{i.status === 'paid' ? `Paid ${day(i.paid_at)}` : i.status === 'void' ? 'Cancelled' : i.overdue ? 'Overdue' : 'Open'}</td></tr>)}</tbody></table>
          : <p className="muted">No invoices yet. The first comes on the 1st after your first rental on invoice.</p>}
        <Form action={companyMember} submit="Leave this business account" variant="ghost sm" className="" confirm="Leave the business account? You can no longer rent on its invoice."><input type="hidden" name="action" value="remove" /></Form>
      </>}
    </div>
  );
}
