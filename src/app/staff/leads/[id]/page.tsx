import { stop } from '@almash/kit/time';
import { PhoneLine } from '@/features/staff/CallButton';
import { LEAD_STATE, sayState } from '@/features/staff/words';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { asStaff, currentStaff } from '@/server/staff';
import { Do } from '@/features/staff/ui';
import { when } from '@/lib/format';
import { LeadEmailBox } from '@almash/kit/ui/lead-email-box';
import '@almash/kit/ui/lead-email.css';
import { AGAIN, heldLine, HOWS, LOST, lostWord, nextLine, RESULTS, sourceWords } from '@almash/kit/leads';
import { CALL_TOPICS, FORM_WORDS } from '@/features/leads/names';
import { addLeadAddress, emailLead } from '@/server/actions/staff';

interface Lead { id: string; created_at: string; status: string; source: string; form: string; path: string | null; name: string | null; email: string | null; phone: string | null; message: string | null; owner_id: string | null; next_step: string | null; owner: string | null; claim_until: string | null; follow_up_at: string | null; lost_why: string | null; write_stop: string | null; offered: { names: string; until: string } | null; call: { id: string; starts_at: string; topic: string } | null;
  typed: Array<{ form: string; about: string | null; at: string; sent: boolean; asked_at: string | null }>;
  notes: Array<{ at: string; body: string; author: string | null }>; staff: Array<{ id: string; name: string }> }
export default async function LeadDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const l = await asStaff<Lead | null>('staff_read', 'lead', { id });
  if (!l) notFound();
  const me = await currentStaff(), now = new Date().getTime(), open = ['new', 'contacted', 'qualified', 'quoted'].includes(l.status), mine = !!l.owner_id && l.owner_id === me?.id;
  return (
    <>
      <p className="row"><Link href="/staff/leads">All leads</Link>{me?.role === 'trust_safety' || ['spam', 'merged', 'unfinished_form', 'phone_box'].some((x) => x === l.status || x === l.source) ? null : <Link href={`/staff/inbox?c=lead:${l.id}`}>Open in the inbox</Link>}{me && ['admin', 'support', 'marketing'].includes(me.role) ? <Link href={`/staff/supplier-quotes?lead=${l.id}`}>Ask suppliers for a price</Link> : null}</p>
      <h1>{l.name ?? l.phone ?? 'Lead'}</h1>
      <div className="grid2">
        <div className="card"><dl className="kv"><dt>Email</dt><dd>{l.email || !['spam', 'merged'].includes(l.status) ? l.write_stop && l.email ? <>{l.email}<br /><span className="small" data-testid="write-stop">{l.write_stop}</span></> : <LeadEmailBox to={l.email} add={addLeadAddress.bind(null, l.id)} send={emailLead.bind(null, l.id)} /> : 'None'}</dd><dt>Phone</dt><dd>{l.phone ? <><PhoneLine phone={l.phone} kind="lead" id={l.id} /></> : 'None'}</dd>
          <dt>From</dt><dd>{sourceWords(l, FORM_WORDS)}{l.path ? <> on {l.path.startsWith('/') ? <a href={l.path}>{l.path}</a> : l.path}</> : null}</dd><dt>Came in</dt><dd>{when(l.created_at)}</dd><dt>Status</dt><dd>{sayState(LEAD_STATE, l.status)}{l.lost_why ? `: ${lostWord(l.lost_why).toLowerCase()}` : ''}</dd><dt>Owner</dt><dd>{heldLine(l, now)}</dd>{l.offered ? <><dt>Offered to</dt><dd>{l.offered.names}, until {when(l.offered.until)}</dd></> : null}{l.call ? <><dt>Booked call</dt><dd>{when(l.call.starts_at)}, {CALL_TOPICS[l.call.topic]?.toLowerCase()}</dd></> : null}<dt>Next step</dt><dd>{[nextLine(l, now), l.next_step].filter(Boolean).join('. ') || 'None'}</dd></dl>
          {l.message ? <p style={{ whiteSpace: 'pre-line', marginTop: 12 }}>{l.message}</p> : null}</div>
        <div className="card stack">
          {open && !l.owner_id ? <Do name="lead_take" values={{ id: l.id }} label="Take it" /> : null}
          {['spam', 'merged'].includes(l.status) ? null : <div data-testid="lead-outcome"><h2 style={{ marginTop: 0 }}>What came of it?</h2><Do name="lead_outcome" values={{ id: l.id }} label="Save" done="Saved.">
            <div className="grid2"><label className="field"><span>How did you contact them?</span><select name="how" defaultValue="call">{HOWS.map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select></label>
              <label className="field"><span>What happened?</span><select name="result" required defaultValue=""><option value="" disabled>Choose</option>{RESULTS.map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select></label>
              <label className="field"><span>Contact them again</span><select name="again" defaultValue="">{AGAIN.map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select></label>
              <label className="field"><span>Why, when it is lost</span><select name="lost_why" defaultValue=""><option value="">Not lost</option>{LOST.map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select></label></div>
            <label className="field"><span>Note (optional)</span><textarea name="note" maxLength={1500} rows={2} /></label></Do></div>}
          {mine && open ? <Do name="lead_give_back" values={{ id: l.id }} label="Give it back" done="Somebody else can take the lead now." variant="ghost sm" /> : null}
          {me?.role === 'marketing' ? null : <Do name="lead_assign" values={{ id: l.id }} label="Assign" done="Assigned."><label className="field"><span>Owner</span><select name="staff_id" defaultValue={l.owner_id ?? ''}>{l.staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label></Do>}
          <Do name="lead_status" values={{ id: l.id }} label="Save status" done="Saved."><label className="field"><span>Status</span><select name="status" defaultValue={l.status}>{['new', 'contacted', 'qualified', 'quoted', 'won', 'lost', 'spam'].map((s) => <option key={s} value={s}>{LEAD_STATE[s]}</option>)}</select></label>
            <label className="field"><span>Next step</span><input type="text" name="next_step" maxLength={200} defaultValue={l.next_step ?? ''} /></label></Do>
        </div>
      </div>
      {l.typed.length ? <><h2>Forms and phone box</h2><ul className="thread" data-testid="lead-typed">{l.typed.map((t, i) => <li key={i}><small>{when(t.at)}</small>{sourceWords({ source: t.form.endsWith('_box') ? 'phone_box' : t.sent ? 'website' : 'unfinished_form', form: t.form }, FORM_WORDS)}{t.about ? `, on ${t.about}` : ''}{t.asked_at ? `. We emailed a link to finish it ${stop(when(t.asked_at))}` : ''}</li>)}</ul></> : null}
      <h2>Notes</h2>
      {l.notes.length ? null : <p className="muted">No notes yet.</p>}
      <ul className="thread">{l.notes.map((n, i) => <li key={i}><small>{n.author ?? 'Staff'} · {when(n.at)}</small>{n.body}</li>)}</ul>
      <div className="card" style={{ marginTop: 14, maxWidth: 560 }}><Do name="lead_note" values={{ id: l.id }} label="Add note" done="Note added."><label className="field"><span>Note</span><textarea name="text" maxLength={2000} required /></label></Do></div>
    </>
  );
}
