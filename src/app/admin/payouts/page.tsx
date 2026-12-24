import { asStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { money, when } from '@/lib/format';

interface D {
  banks: Array<{ id: string; holder: string; institution_no: string; transit_no: string; last4: string; lister: string | null }>;
  waiting: Array<{ id: string; lister: string | null; reference: string; amount_cents: number; eligible_at: string; bank_verified: boolean }>;
  failed: Array<{ id: string; reference: string; amount_cents: number; error: string | null }>;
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
      {d.failed.length ? <><h2>Failed payouts</h2><Table head={['Amount', 'For', 'Why']} label="Failed payouts" rows={d.failed.map((f) => [money(f.amount_cents), f.reference, f.error ?? 'Failed'])} /></> : null}
    </>
  );
}
