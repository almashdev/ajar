import Link from 'next/link';
import { asStaff, mayChange, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { FINDER_STATE } from '@/features/leads/names';
import { day, money } from '@/lib/format';

// Members who bring listers for a fixed fee (0290). The fee is a To do for Finance when the lead is won; it is paid outside this page.
export interface Finders { finders: Array<{ id: string; name: string; email: string; fee_cents: number; active: boolean; brought: number; won: number }>; rows: Array<{ id: string; lead_id: string | null; business: string; state: string; why: string | null; fee_cents: number; created_at: string; finder: string; finder_email: string }> }
export default async function LeadFinders() {
  const s = await requireStaff('/staff/finders'), [d, write] = await Promise.all([asStaff<Finders>('staff_read', 'lead_finders'), mayChange('payments')]), admin = s.role === 'admin';
  return (
    <>
      <h1>Lead finders</h1>
      <p className="muted">Members who bring us businesses that want to list. They get a fixed fee for each one that lists. We only prepare the fee here: send it the usual way, then write it down.</p>
      <h2>Businesses they brought</h2>
      <Table label="Businesses brought" ids={d.rows.map((r) => r.id)} empty="Nobody was brought yet." head={['Business', 'Brought by', 'Day', 'Fee', 'Where it stands', '']} rows={d.rows.map((r) => [r.lead_id && admin ? <Link key="b" href={`/staff/leads/${r.lead_id}`}>{r.business}</Link> : r.business, <span key="w">{r.finder}<br /><span className="small muted">{r.finder_email}</span></span>, day(r.created_at), money(r.fee_cents), <span key="s">{r.state === 'ready' ? 'They list with us: the fee is to be paid' : FINDER_STATE[r.state]}{r.why ? <><br /><span className="small muted">{r.why}</span></> : null}</span>,
        r.state === 'ready' && write ? <div key="a" className="stack"><Do name="lead_finder_do" values={{ do: 'paid', id: r.id }} label="I paid it" done="Written down." confirm={`Did you send ${money(r.fee_cents)} to ${r.finder}? This page sends no money.`} />
          <details><summary>No fee</summary><Do name="lead_finder_do" values={{ do: 'refuse', id: r.id }} label="Save" done="Saved. They read why."><label className="field"><span>Why (they read this)</span><input name="why" required maxLength={300} /></label></Do></details></div> : null])} />
      <h2>Lead finders</h2>
      <Table label="Lead finders" empty="No lead finder yet." head={['Name', 'Email', 'Fee', 'Brought', 'Listed', '']} rows={d.finders.map((f) => [f.active ? f.name : `${f.name} (stopped)`, f.email, money(f.fee_cents), f.brought, f.won, admin && f.active ? <Do key="s" name="lead_finder_do" values={{ do: 'stop', id: f.id }} label="Stop" variant="ghost sm" done="Stopped. Their list stays open to read." confirm={`Stop ${f.name}? Fees already earned stay.`} /> : null])} />
      {admin ? <div className="card" style={{ maxWidth: 560, marginTop: 14 }}><Do name="lead_finder_do" values={{ do: 'add' }} label="Add a lead finder" done="Added. They open Leads you bring in their account."><p className="small muted">They need an account with a confirmed email address. Add them again to change the fee for the next businesses.</p>
        <label className="field"><span>Their email address</span><input type="email" name="email" required /></label><label className="field"><span>Fee for each business that lists ($)</span><input name="fee" inputMode="decimal" required /></label></Do></div> : null}
    </>
  );
}
