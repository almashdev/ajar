import Link from 'next/link';
import { fillScript, type Board, type BoardRow } from '@almash/kit/steps';
import { asStaff, requireStaff } from '@/server/staff';
import { Do } from '@/features/staff/ui';
import { when } from '@/lib/format';

// The lister onboarding board (0086; kit steps): every listing by step, days at the step, the next action and whose it
// is, a call script per step, a nudge (once a day) on the lister's turn; an Admin marks a step done or not needed.
type Row = BoardRow & { place: string; owner: string; first_name: string; owner_page: string };
type B = Omit<Board, 'rows'> & { rows: Row[]; agent: string | null };
const WHO = { owner: 'the lister', ops: 'Trust and safety', sales: 'Support', admin: 'an Admin' } as const;
export const metadata = { title: 'Lister onboarding' };
export default async function Onboarding() {
  const st = await requireStaff('/staff/onboarding');
  const b = await asStaff<B>('staff_read', 'lister_board', {});
  const open = b.rows.filter((r) => r.stage);
  return (<>
    <h1>Lister onboarding</h1>
    <p className="muted">Every listing, step by step. A step that waits more than {b.stall_days} days gives Support a call to make.</p>
    {b.stages.map((s) => {
      const rows = open.filter((r) => r.stage === s.code);
      return <section key={s.code} className="card"><h2 style={{ marginTop: 0 }}>{s.label} ({rows.length})</h2>
        <p className="muted">Who acts: {WHO[s.actor]}. Usually {s.expected.toLowerCase()}.</p>
        {rows.length ? <ul className="list">{rows.map((r) => <li key={r.subject_id} data-row={r.subject_id}>
          <p><Link href={r.owner_page}>{r.place}</Link> <span className="muted">{r.owner}, {r.days_in_stage} days{r.stalled ? ' (waiting too long)' : ''}{r.nudges ? `, nudged ${r.nudges}, last ${when(r.last_nudge_at)}` : ''}</span></p>
          <p>Next: {r.next_action}</p>
          <details><summary>Call script</summary><p>{fillScript(s.call_script, { first_name: r.first_name, agent: b.agent ?? '', place: r.place })}</p></details>
          <div className="row">
            {s.actor === 'owner' && (st.role === 'admin' || st.role === 'support') ? <Do name="lister_nudge" values={{ listing_id: r.subject_id }} label="Send a nudge" variant="ghost sm" done="Sent. The lister got an email." /> : null}
            {st.role === 'admin' ? <details><summary>Mark this step</summary><Do name="lister_step_override" values={{ listing_id: r.subject_id, code: s.code }} label="Save" done="Saved.">
              <label className="field"><span>Mark it</span><select name="status" defaultValue="done"><option value="done">Done</option><option value="not_needed">Not needed</option></select></label>
              <label className="field"><span>Why (kept with the step)</span><input name="note" required minLength={3} maxLength={300} /></label></Do></details> : null}
          </div></li>)}</ul> : <p className="muted">Nobody at this step.</p>}
      </section>;
    })}
    <p className="muted">Live: {b.rows.length - open.length} listing{b.rows.length - open.length === 1 ? '' : 's'} with every step done.</p>
  </>);
}
