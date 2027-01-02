import Link from 'next/link';
import { LEAD_STATE, sayState } from '@/features/staff/words';
import { asStaff, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { plural, when, sayPhone } from '@/lib/format';
import { LeadDashboard } from '@almash/kit/lead-dashboard/view';
import { rangeOf, type LeadDashboardData } from '@almash/kit/lead-dashboard';
import '@almash/kit/lead-dashboard/lead-dashboard.css';
import { gateTotals, heldLine, lostWord, nextLine, sourceWords, type GateDay } from '@almash/kit/leads';
import { MailAside } from '@almash/kit/mail-in/MailAside';
import type { MailRow } from '@almash/kit/mail-in/MailList';
import { mailCustomer } from '@/server/actions/mail-aside';
import { CallDesk, type Calls } from '@/features/leads/CallDesk';
import { heatLine, type Heat } from '@/features/leads/heat';
import { AGE, FORM_WORDS, HOW_IN, SORT, WHOSE } from '@/features/leads/names';

interface Lead { id: string; created_at: string; status: string; source: string; form: string; name: string | null; email: string | null; phone: string | null; message: string | null; owner: string | null; owner_id: string | null; path: string | null; claim_until: string | null; follow_up_at: string | null; last_contact_at: string | null; lost_why: string | null; heat: Heat }
interface Side { id: string; name: string | null; email: string | null; phone: string | null; source: string; created_at: string }
interface Offer { id: string; source: string; form: string; path: string | null; about: string | null; by_phone: boolean; created_at: string; until: string | null }
interface Quiet { id: string; name: string | null; email: string; last_contact_at: string }
interface Dup { keep: Side; other: Side; same: string }
export default async function Leads({ searchParams }: { searchParams: Promise<{ status?: string; view?: string; range?: string; source?: string; owner?: string; days?: string; sort?: string; q?: string; before?: string }> }) {
  const q = await searchParams, status = q.status ?? '', role = (await requireStaff('/staff/leads')).role, mayDash = role !== 'trust_safety', dash = mayDash && q.view === 'dashboard', mayAside = role === 'admin' || role === 'support', aside = mayAside && q.view === 'aside', calls = mayDash && q.view === 'calls';
  const chips = <ul className="chips">{[['', 'Open'], ['new', 'New'], ['contacted', 'Contacted'], ['won', 'Won'], ['lost', 'Lost'], ['spam', 'Spam'], ['merged', 'Merged']].map(([k, l]) => <li key={k}><Link href={k ? `/staff/leads?status=${k}` : '/staff/leads'} aria-current={!dash && !aside && !calls && k === status ? 'page' : undefined}>{l}</Link></li>)}{mayDash ? <li><Link href="/staff/leads?view=calls" aria-current={calls ? 'page' : undefined}>Booked calls</Link></li> : null}{mayDash ? <li><Link href="/staff/leads?view=dashboard" aria-current={dash ? 'page' : undefined}>Dashboard</Link></li> : null}{mayAside ? <li><Link href="/staff/leads?view=aside" aria-current={aside ? 'page' : undefined}>Set aside</Link></li> : null}</ul>;
  if (calls) return <><h1>Leads</h1>{chips}<CallDesk d={await asStaff<Calls>('staff_read', 'meetings')} hours={role !== 'marketing'} /></>;
  if (aside) {
    const before = q.before && !Number.isNaN(Date.parse(q.before)) ? q.before : undefined, { rows } = await asStaff<{ rows: MailRow[] }>('staff_read', 'mail_aside', { before });
    return <><h1>Leads</h1>{chips}<p className="muted">Emails that need no answer, newest first.</p>
      <MailAside rows={rows} time={when} customer={mailCustomer} older={rows.length === 50 ? `/staff/leads?view=aside&before=${encodeURIComponent(rows[49]!.at)}` : undefined} look={{ list: 'mail-aside', row: 'card', title: 'mail-subject', note: 'small muted', warn: 'badge', body: 'small', main: 'btn sm', empty: 'muted' }} /></>;
  }
  if (dash) {
    const [d, box] = await Promise.all([asStaff<LeadDashboardData>('staff_read', 'lead_dashboard', { range: rangeOf(q.range) }), asStaff<{ days: GateDay[] }>('staff_read', 'lead_box')]);
    const gates = ([['Photos', 'photos'], ['Calendar', 'dates']] as const).map(([l, g]) => [l, gateTotals(box.days.filter((x) => x.gate === g))] as const);
    return <><h1>Leads</h1>{chips}<LeadDashboard d={d} base="/staff/leads?view=dashboard" words={{ request: 'Rent requests', win: 'Rentals', money: 'Rental value' }} />
      <h2>Phone box, last 30 days</h2><Table label="Phone box" head={['Where', 'Shown', 'Gave a number', 'Skipped', 'Closed']} rows={gates.map(([l, t]) => [l, t.shown, t.given, t.skipped, t.closed])} /></>;
  }
  const f = { source: q.source ?? '', owner: q.owner ?? '', days: q.days ?? '', sort: q.sort ?? '', q: (q.q ?? '').slice(0, 80) }, picked = Object.values(f).some(Boolean), now = new Date().getTime();
  const pick = (name: keyof typeof f, label: string, list: ReadonlyArray<readonly [string, string]>) => <label className="field"><span>{label}</span><select name={name} defaultValue={f[name]}>{list.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>;
  const [rows, box, dup, silent, offers] = await Promise.all([asStaff<Lead[]>('staff_read', 'leads', { status, ...f }), asStaff<{ waiting: number }>('staff_read', 'lead_box'), asStaff<{ rows: Dup[] }>('staff_read', 'lead_duplicates').catch(() => ({ rows: [] as Dup[] })), role === 'trust_safety' || status ? [] : asStaff<Quiet[]>('staff_read', 'lead_followups'), role === 'marketing' ? asStaff<Offer[]>('staff_read', 'lead_offers') : []]);
  return (
    <>
      <h1>Leads</h1>
      {chips}
      {offers.length ? <section className="stack" data-testid="lead-offers"><h2>Your turn</h2>{offers.map((o) => <div className="card stack" key={o.id} data-row={o.id}><p style={{ margin: 0 }}><strong>{sourceWords(o, FORM_WORDS)}{o.path ? `, on ${o.path}` : ''}</strong><br />{o.about || (o.by_phone ? 'They left a phone number.' : 'They left an email address.')}</p>
        <p className="small muted" style={{ margin: 0 }}>Came in {when(o.created_at)}{o.until && Date.parse(o.until) > now ? `. Yours to take until ${when(o.until)}` : '. Others may take it now too'}</p><Do name="lead_take" values={{ id: o.id }} label="Take it" /></div>)}</section> : null}
      {box.waiting ? <div className="row"><Do name="lead_take" label={`Take the next lead (${box.waiting} waiting)`} variant="" /></div> : null}
      <form method="get" action="/staff/leads" className="lead-filters" data-testid="lead-filters">{status ? <input type="hidden" name="status" value={status} /> : null}
        <label className="field"><span>Search</span><input type="search" name="q" defaultValue={f.q} maxLength={80} placeholder="Name, phone, email or page" /></label>
        {pick('source', 'How they came in', HOW_IN)}{role === 'marketing' ? null : pick('owner', 'Whose', WHOSE)}{pick('days', 'Came in', AGE)}{pick('sort', 'Order', SORT)}
        <div className="row"><button className="btn sm">Show</button>{picked ? <Link href={status ? `/staff/leads?status=${status}` : '/staff/leads'}>Clear</Link> : null}</div></form>
      <Table list={{ tools: false }} empty={picked ? 'No lead fits these filters.' : 'No leads here.'} head={['Lead', 'How they came in', 'About', 'Status', 'Owner', 'Next', 'Came in', '']}
        rows={rows.map((l) => [<span key="l"><Link href={`/staff/leads/${l.id}`}>{l.name ?? l.phone ?? l.email ?? 'No name'}</Link>{l.heat.why.length ? <span className="small muted" style={{ display: 'block' }} data-testid="lead-heat">{heatLine(l.heat)}</span> : null}</span>, sourceWords(l, FORM_WORDS), <span key="m" className="small">{(l.message ?? l.path ?? '').slice(0, 120)}</span>, l.lost_why ? `Lost: ${lostWord(l.lost_why).toLowerCase()}` : sayState(LEAD_STATE, l.status), heldLine(l, now), nextLine(l, now) ?? '', when(l.created_at),
          l.owner_id ? null : <Do key="t" name="lead_take" values={{ id: l.id }} label="Take it" />])} />
      {silent.length ? <details className="card" data-testid="lead-followups"><summary><strong>Gone quiet ({silent.length})</strong></summary>
        <p className="small muted">We wrote to them, and they have been quiet for two days or more. Each person is asked once.</p>
        <Table label="Gone quiet" head={['Lead', 'Email', 'Last contact']} rows={silent.map((x) => [<Link key="l" href={`/staff/leads/${x.id}`}>{x.name ?? 'No name'}</Link>, x.email, when(x.last_contact_at)])} />
        <blockquote className="small">Do you still need help? We wrote to you and have not heard back. If you still need us, tell us and a person picks it up again.</blockquote>
        <Do name="lead_followup_send" values={{ ids: silent.map((x) => x.id).join(',') }} label="Ask them all" confirm={`Send this email to ${plural(silent.length, 'person', 'people')}?`} /></details> : null}
      {dup.rows.length ? <section className="card stack" style={{ marginTop: 16 }} data-testid="lead-duplicates"><h2 style={{ marginTop: 0 }}>Possible duplicates ({dup.rows.length})</h2>
        <p className="small muted">The same email or phone number came in more than once. Merging keeps the first lead with the notes, details and sources of both.</p>
        <ul className="thread">{dup.rows.map((d) => <li key={d.other.id}><small>Same {d.same}: {d.same === 'email' ? d.keep.email : sayPhone(d.keep.phone ?? '')}</small>
          <p><Link href={`/staff/leads/${d.keep.id}`}>{d.keep.name ?? 'No name'}</Link> ({d.keep.source.replace(/_/g, ' ')}, {when(d.keep.created_at)}) and <Link href={`/staff/leads/${d.other.id}`}>{d.other.name ?? 'No name'}</Link> ({d.other.source.replace(/_/g, ' ')}, {when(d.other.created_at)})</p>
          <Do name="lead_merge" values={{ keep: d.keep.id, other: d.other.id }} label="Merge into the first" confirm="Merge these two leads? The later one is closed as merged." done="Merged." /></li>)}</ul></section> : null}
    </>
  );
}
