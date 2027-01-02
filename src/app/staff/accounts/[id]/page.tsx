import { Fragment } from 'react';
import { stop } from '@almash/kit/time';
import { PhoneLine } from '@/features/staff/CallButton';
import { DOC_STAFF, DOC_STATE, hasLine, TERMS_STATE, type Has, type ListerDoc, type ProgramTerms } from '@/features/people/words';
import { accountJoinLook } from '@/server/actions/people';
import { EMAIL_STOPPED, LISTER_STATE, LISTER_TYPE, plainWords, sayState } from '@/features/staff/words';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { asStaff, currentStaff, mayChange } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { STATUS_WORDS, day, when, plural } from '@/lib/format';
import { Form } from '@/features/forms/Form';
import { startActAs } from '@/server/actions/act-as';
import { money } from '@/lib/format';
import { LeadEmailBox } from '@almash/kit/ui/lead-email-box';
import '@almash/kit/ui/lead-email.css';
import { History } from '@almash/kit/inbox/History';
import '@almash/kit/inbox/inbox.css';
import { emailLead } from '@/server/actions/staff';
import { StaffDataChecks } from '@/features/staff/DataChecks';

interface Risk { score: number; age_days: number; fraud_at: string | null; flags: Array<{ code: string; level: number; text: string }>; id: { status: string; valid_until: string | null } | null;
  payments: { paid: number; failed: number; paid_cents: number; refunded_cents: number }; disputes: number; claims: number; cancelled: number; late: number; rating: { count: number; average: number | null }; duplicates: number;
  timeline: Array<{ at: string; what: string; url?: string }> }
const LEVEL = ['', 'Watch', 'Look now', 'Act'];
// the database writes its own codes into a timeline line: they read as words here
const inWords = (what: string) => what.replace(/_/g, ' ').replace(/ cad\)$/, ' CAD)');

interface Acc { id: string; name: string; email: string; phone: string | null; verified: boolean; lister_status: string; lister_type: string | null; lister_answers: Record<string, string>; suspended: boolean; suspended_reason: string | null; person_only: boolean; person_only_why: string | null; email_stopped: string | null; created_at: string;
  listings: Array<{ id: string; title: string; slug: string | null; status: string }>; requests: Array<{ id: string; number: string; status: string; as: string; created_at: string }>;
  terms: ProgramTerms | null; documents: ListerDoc[] | null; emails: string[]; merged_into: string | null; joined: Joined[] }
interface Joined { at: string; by: string | null; reason: string }
interface Look { found: boolean; id: string; name: string; email: string; since: string; has: Has; stop: string | null; fees: boolean }
export default async function AccountDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ join?: string }> }) {
  const [{ id }, { join = '' }] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [a, me, risk, dc] = await Promise.all([asStaff<Acc | null>('staff_read', 'account', { id }), currentStaff(), asStaff<Risk | null>('staff_read', 'account_risk', { id }).catch(() => null), asStaff<{ issues: unknown }>('staff_read', 'data_checks', { id }).catch(() => ({ issues: [] }))]);
  if (!a) notFound();
  const may = me?.role === 'admin' || me?.role === 'trust_safety', mail = (may || me?.role === 'support') && !a.email_stopped && await mayChange('users');
  // Finance reads the history of a member with money in a rental or a sale: the database decides
  const history = me?.role !== 'finance' || await asStaff('staff_read', 'inbox', { what: 'history', person: a.id, only: 'work' }).then(() => true, () => false);
  const look = me?.role === 'admin' && /^[0-9a-f-]{36}$/.test(join) && !a.merged_into ? await asStaff<Look>('admin_read', 'account_join_look', { id: a.id, other: join }).catch(() => null) : null;
  const log = me?.role === 'admin' ? await asStaff<Array<{ id: string; staff: string; reason: string; started_at: string; ended_at: string | null; calls: number; mode: string; pages: number }>>('admin_read', 'act_as_log', { account_id: a.id }).catch(() => []) : [];
  return (
    <>
      <p><Link href="/staff/accounts">All accounts</Link></p>
      <h1>{a.name}</h1>
      {a.merged_into ? <p className="note" data-testid="merged-into">This account was joined with another one and is closed. <Link href={`/staff/accounts/${a.merged_into}`}>Open the account that goes on</Link>.</p> : null}
      <StaffDataChecks issues={dc.issues} who={a.name} id={a.id} />
      <div className="card"><dl className="kv"><dt>Email</dt><dd>{mail ? <LeadEmailBox to={a.email} send={emailLead.bind(null, `inbox:${a.id}`)} /> : a.email} ({a.verified ? 'confirmed' : 'not confirmed'})</dd>{a.emails.length ? <><dt>Also signs in with</dt><dd>{a.emails.join(', ')}</dd></> : null}<dt>Phone</dt><dd>{a.phone ? <PhoneLine phone={a.phone} kind="account" id={a.id} /> : 'None'}</dd>
        <dt>Lister</dt><dd>{sayState(LISTER_STATE, a.lister_status)}{a.lister_type ? `: ${sayState(LISTER_TYPE, a.lister_type)}` : ''}</dd>{Object.entries(a.lister_answers).map(([k, v]) => <Fragment key={k}><dt>{plainWords(k)}</dt><dd>{v}</dd></Fragment>)}
        {a.email_stopped ? <><dt>Email works</dt><dd><strong>No. {EMAIL_STOPPED[a.email_stopped]}</strong></dd></> : null}<dt>Joined</dt><dd>{when(a.created_at)}</dd>{a.suspended ? <><dt>Suspended</dt><dd>{a.suspended_reason}</dd></> : null}</dl></div>
      {may ? <div className="card" style={{ marginTop: 14, maxWidth: 560 }}>{a.suspended
        ? <Do name="account_suspend" values={{ id: a.id, on: 'false' }} label="Lift the suspension" confirm="Let this person sign in again?" done="The account can sign in again." />
        : <Do name="account_suspend" values={{ id: a.id, on: 'true' }} label="Suspend account" variant="danger sm" confirm="Suspend this account? It is signed out at once." done="Suspended and signed out."><label className="field"><span>Reason</span><input type="text" name="reason" required maxLength={200} /></label></Do>}</div> : null}
      {may || me?.role === 'support' ? <div className="card stack" style={{ marginTop: 14, maxWidth: 560 }} data-testid="person-only">
        {a.person_only ? <><p style={{ margin: 0 }}><strong>Only a person writes to this customer.</strong> {a.person_only_why}</p><Do name="account_person_only" values={{ id: a.id, on: 'false' }} label="Let the site write again" done="Reminders and alerts go out again." /></>
          : <details className="act"><summary className="btn btn--ghost btn--sm ghost sm">Only a person writes to them</summary><Do name="account_person_only" values={{ id: a.id, on: 'true' }} label="Stop automatic messages" done="Only a person writes to them now.">
            <p className="small muted">Reminders, news, texts, phone alerts and our agents stop. Sign-in, money, request and booking notices still go.</p><label className="field"><span>Why</span><input type="text" name="reason" required minLength={3} maxLength={300} /></label></Do></details>}</div> : null}
      {a.terms?.signed_at || a.terms?.asked || a.documents?.length ? <section className="card stack" style={{ marginTop: 14 }} data-testid="lister-papers"><h2 style={{ marginTop: 0 }}>Lister papers</h2>
        {a.terms?.signed_at || a.terms?.asked ? <p>Program terms: {TERMS_STATE[a.terms.state]}{a.terms.signed_at ? ` (version ${a.terms.signed_version}, ${when(a.terms.signed_at)})` : ''}{a.terms.document_id ? <> <a href={`/account/documents/${a.terms.document_id}`}>Signed copy</a></> : null}</p> : null}
        {a.documents?.length ? <ul>{a.documents.map((d) => <li key={d.id}><Link href={`/staff/lister-documents?on=${d.id}`}>{DOC_STAFF[d.kind]}</Link>: {DOC_STATE[d.status]}{d.expires_on ? `, good until ${day(d.expires_on)}` : ''}</li>)}</ul> : null}</section> : null}
      {a.joined.length ? <section className="card stack" style={{ marginTop: 14 }} data-testid="joined"><h2 style={{ marginTop: 0 }}>Joined accounts</h2><ul>{a.joined.map((j) => <li key={j.at}>{when(j.at)}, {j.by ? `by ${j.by}: ${j.reason}` : 'by the member, who proved both addresses'}</li>)}</ul></section> : null}
      {risk ? <section className="card stack" style={{ marginTop: 14 }} aria-labelledby="risk-h" data-testid="risk-panel">
        <h2 id="risk-h" style={{ marginTop: 0 }}>Risk panel</h2>
        <p className="small muted">Score {risk.score}: the sum of the signs below (Watch 1, Look now 2, Act 3).</p>
        {risk.fraud_at ? <p className="note bad">Removed as fraud on {stop(when(risk.fraud_at))}</p> : null}
        {risk.flags.length ? <ul>{risk.flags.map((f) => <li key={f.code}><strong>{LEVEL[f.level]}</strong>: {f.text}</li>)}</ul> : <p className="muted">No warning signs.</p>}
        <dl className="kv"><dt>Account age</dt><dd>{risk.age_days} {risk.age_days === 1 ? 'day' : 'days'}</dd><dt>ID</dt><dd>{risk.id ? `${plainWords(risk.id.status)}${risk.id.valid_until ? `, good until ${risk.id.valid_until}` : ''}` : 'Not sent'}</dd>
          <dt>Card payments</dt><dd>{risk.payments.paid} paid ({money(risk.payments.paid_cents)}), {risk.payments.failed} failed, {money(risk.payments.refunded_cents)} refunded</dd>
          <dt>Disputes and claims</dt><dd>{plural(risk.disputes, 'dispute')}, {plural(risk.claims, 'claim')}</dd><dt>Cancelled by them</dt><dd>{risk.cancelled}</dd><dt>Late returns</dt><dd>{risk.late}</dd>
          <dt>Rated by listers</dt><dd>{risk.rating.count ? `${risk.rating.average} of 5 from ${risk.rating.count}` : 'No ratings yet'}</dd><dt>Copied listings</dt><dd>{risk.duplicates}</dd></dl>
        {may && !risk.fraud_at ? <details className="act"><summary className="btn btn--sm danger sm">Remove as fraud</summary>
          <Do name="account_fraud" values={{ id: a.id }} label="Remove this account" variant="danger sm" confirm="Remove as fraud? The person is suspended and signed out, every listing comes down and unpaid requests are cancelled." done="Removed. Paid rentals, if any, are on Finance's to do list.">
            <label className="field"><span>Why (kept in the audit log)</span><input type="text" name="reason" required minLength={3} maxLength={300} /></label></Do></details> : null}
        <h3>Timeline</h3>
        <Table label="Timeline" head={['When', 'What']} rows={risk.timeline.map((t) => [when(t.at), t.url ? <Link key="t" href={t.url}>{inWords(t.what)}</Link> : inWords(t.what)])} />
      </section> : null}
      {me?.role === 'admin' && !a.merged_into ? <details className="act" style={{ marginTop: 14 }} data-testid="view-as"><summary className="btn btn--ghost btn--sm ghost sm">Look at this account</summary>
        <div className="card" style={{ maxWidth: 560 }}><Form action={startActAs} submit="Look at the account" variant="sm"><input type="hidden" name="account_id" value={a.id} /><input type="hidden" name="mode" value="view" />
          <label className="field"><span>Why (kept in the audit log)</span><input type="text" name="reason" required minLength={3} maxLength={300} /></label>
          <p className="small muted">You see every page as the member does. Every change is refused, and it ends by itself after a short time.</p></Form></div></details> : null}
      {me?.role === 'admin' && !a.suspended ? <details className="act" style={{ marginTop: 14 }} data-testid="act-as"><summary className="btn btn--ghost btn--sm ghost sm">Open this account as the member</summary>
        <div className="card" style={{ maxWidth: 560 }}><Form action={startActAs} submit="Open the account" variant="sm"><input type="hidden" name="account_id" value={a.id} />
          <label className="field"><span>Why (kept in the audit log)</span><input type="text" name="reason" required minLength={3} maxLength={300} /></label>
          <p className="small muted">For helping with onboarding. Every change you make is logged with your name. Payments, payouts and passwords stay read-only, and the member is not told you looked.</p></Form></div></details> : null}
      {me?.role === 'admin' && !a.merged_into ? <details className="act" style={{ marginTop: 14 }} open={!!look} data-testid="account-join"><summary className="btn btn--ghost btn--sm ghost sm">Join with another account</summary>
        <div className="card stack" style={{ maxWidth: 560 }}>
          {look?.found ? <><p><strong>{look.name}</strong> ({look.email}), since {day(look.since)}: {hasLine(look.has)}.</p>
            {look.stop ? <p className="note bad">{look.stop}</p> : <>{look.fees ? <p className="note">The two accounts have different fees. This account keeps its own.</p> : null}
              <Do name="account_join" values={{ id: a.id, other: look.id }} label={`Join it into ${a.name}`} confirm={`Join ${look.email} into this account? It cannot be undone.`} done="Joined. Both addresses were emailed and both sign in to this account.">
                <label className="field"><span>How you know that both belong to one person</span><input type="text" name="reason" required minLength={10} maxLength={300} /><small>The member proves it best: on their Sign-in addresses page they join the accounts themselves.</small></label></Do></>}
            <p><Link href={`/staff/accounts/${a.id}`}>Choose another account</Link></p></>
            : <Form action={accountJoinLook} submit="Look it up" variant="sm"><input type="hidden" name="id" value={a.id} /><label className="field"><span>Email address of the other account</span><input type="email" name="other" required maxLength={200} /></label>
              <p className="small muted">Everything of the other account comes here: rentals, listings, reviews, credit and history. This account stays. You see what it holds before you join.</p></Form>}</div></details> : null}
      {log.length ? <><h2>Opened by an Admin</h2><Table label="Opened by an Admin" head={['Admin', 'Why', 'When', 'What']} rows={log.map((x) => [x.staff, x.reason, when(x.started_at), x.mode === 'view' ? `Looked only, ${plural(x.pages, 'kind')} of page data` : plural(x.calls, 'change')])} /></> : null}
      {history ? <details className="card" style={{ marginTop: 14 }}><summary>History</summary><History person={a.id} /></details> : null}
      <h2>Listings</h2>
      <Table head={['Listing', 'Status']} rows={a.listings.map((l) => [l.slug && l.status === 'published' ? <Link key="l" href={`/listing/${l.slug}`}>{l.title}</Link> : l.title || 'Untitled draft', STATUS_WORDS[l.status] ?? l.status])} empty="No listings." />
      <h2>Rent requests</h2>
      <Table head={['Request', 'As', 'Status', 'Sent']} rows={a.requests.map((r) => [<Link key="r" href={`/staff/requests/${r.id}`}>{r.number}</Link>, plainWords(r.as), STATUS_WORDS[r.status] ?? r.status, when(r.created_at)])} empty="No requests." />
    </>
  );
}
