import { asStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { money, when } from '@/lib/format';

interface Stuck { id: string; lister: string | null; reference: string; amount_cents: number; error: string | null; status: string; request_id: string | null; transfer_id: string | null }
interface D {
  banks: Array<{ id: string; holder: string; institution_no: string; transit_no: string; last4: string; lister: string | null }>;
  waiting: Array<{ id: string; lister: string | null; reference: string; amount_cents: number; eligible_at: string; bank_verified: boolean }>;
  failed: Stuck[];
  on: boolean;
}
// Lister payouts through Airwallex (REQ-088). A lister's bank account is verified here first; each payout is approved here
// before the job sends it. A payout with no approval, or whose lister has no verified account, is paid by hand (an Admin To do).
export default async function Payouts() {
  const d = await asStaff<D>('admin_read', 'payout_approvals');
  return (
    <>
      <h1>Payout approvals</h1>
      <p>Verify a lister's bank account, then approve each payout. Nothing is sent without your approval.</p>
      <h2>Sending</h2>
      <p>{d.on ? 'On: approved payouts are sent through Airwallex.' : 'Off: nothing is sent through Airwallex.'}</p>
      <Do name="payout_switch" values={{ on: d.on ? 'false' : 'true' }} label={d.on ? 'Turn off' : 'Turn on'} done={d.on ? 'Sending is off.' : 'Sending is on.'} confirm={d.on ? 'Stop sending payouts? Approved ones wait.' : 'Start sending approved payouts to listers?'} />
      <h2>Bank accounts to verify</h2>
      <Table head={['Lister', 'Name on the account', 'Institution', 'Transit', 'Account ends', 'Action']} empty="None waiting." label="Bank accounts to verify"
        rows={d.banks.map((b) => [b.lister ?? 'Lister', b.holder, b.institution_no, b.transit_no, b.last4, <Do key={b.id} name="payout_bank_verify" values={{ id: b.id }} label="Verified with the lister" confirm={`Did you check the account ending ${b.last4} with ${b.lister ?? 'the lister'}?`} done="Bank account verified." />])} />
      <h2>Payouts to approve</h2>
      <Table head={['Lister', 'Amount', 'For', 'Due from', 'Action']} empty="None waiting." label="Payouts to approve"
        rows={d.waiting.map((w) => [w.lister ?? 'Lister', money(w.amount_cents), w.reference, when(w.eligible_at),
          w.bank_verified ? <Do key={w.id} name="payout_approve" values={{ id: w.id }} label="Approve" confirm={`Pay ${money(w.amount_cents)} to ${w.lister ?? 'the lister'}?`} done="Approved. It is sent within a minute." /> : 'No verified bank account: paid by hand'])} />
      {d.failed.length ? <><h2>Payouts that did not go</h2>
        <p>Release sends it back to be approved again. Cancel ends it: the money stays with Ajar.</p>
        <Table head={['Lister', 'Amount', 'For', 'Why', 'Action']} label="Payouts that did not go"
          rows={d.failed.map((f) => [f.lister ?? 'Lister', money(f.amount_cents), f.reference, <Why key="w" f={f} />, <WayOut key={f.id} f={f} />])} /></> : null}
    </>
  );
}

const STATE: Record<string, string> = { failed: 'Failed', held: 'On hold', pending: 'Not sent', sent: 'Not approved in Airwallex' };
function Why({ f }: { f: Stuck }) {
  return <>{STATE[f.status] ?? f.status}{f.error ? `: ${f.error}` : ''}{f.request_id ? <><br /><span className="small muted">Request id {f.request_id}</span></> : null}{f.transfer_id ? <><br /><span className="small muted">Transfer {f.transfer_id}</span></> : null}</>;
}
/** Release and cancel (0141). A sent one was not approved in Airwallex, and can still be until it is cancelled there; a tried one
 *  may be there without an answer kept here, so its cancel asks for a look first. The database checks each of these again. */
function WayOut({ f }: { f: Stuck }) {
  const back = f.status === 'sent', gone = `I cancelled transfer ${f.transfer_id} in Airwallex`;
  return <details><summary>Release or cancel</summary><div style={{ display: 'grid', gap: 20, marginTop: 8 }}>
    {f.status !== 'pending' ? <Do name="payout_release" values={{ id: f.id }} label="Release" done="Released. Approve it to send it again." confirm={`Release ${money(f.amount_cents)} for ${f.reference}?`}>
      {back ? <Tick label={gone} /> : null}</Do> : null}
    <Do name="payout_cancel" values={{ id: f.id }} label="Cancel the payout" done="Cancelled. It will not be paid." confirm={`Cancel ${money(f.amount_cents)} for ${f.reference}?`}>
      <label className="field"><span>Why</span><input type="text" name="reason" required minLength={3} maxLength={300} /></label>
      {back ? <Tick label={gone} /> : f.request_id ? <Tick label="I looked in Airwallex and there is no transfer" /> : null}</Do>
  </div></details>;
}
const Tick = ({ label }: { label: string }) => <label className="check"><input type="checkbox" name="checked" required /> <span>{label}</span></label>;
