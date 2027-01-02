import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { day, money } from '@/lib/format';
import { requireAccount } from '@/server/account';
import { Form } from '@/features/forms/Form';
import { bankSave, startPayoutSetup, withdraw } from '@/server/actions/pay';
import { refreshPayoutAccount } from '@/server/payouts';
import { payments } from '@/integrations/payments';

// The lister's money: what is pending (paid, the rental not closed yet), available (closed) and withdrawn, the payout
// account with the payment provider, and the withdrawal. The renter's fee is never shown here.
export const metadata = privateMeta('My payouts');
interface B { tips_cents?: number; fees_owed_cents: number; pending_cents: number; available_cents: number; withdrawn_cents: number; by_hand_cents: number; sent_cents: number; auto: boolean; min_cents: number; min_days: number; account: { account_id: string; payouts_enabled: boolean; details_submitted: boolean; currently_due: string[] } | null;
  rows: Array<{ id: string; number: string; title: string; end_date: string; earnings_cents: number; rental_cents: number; commission_cents: number; state: string }> }
const STATE: Record<string, string> = { pending: 'Pending', available: 'Available', sending: 'On its way', sent: 'Paid out', held: 'On hold', failed: 'Being retried', reversed: 'Reversed', canceled: 'Cancelled' };
export default async function Payouts({ searchParams }: { searchParams: Promise<{ back?: string }> }) {
  const a = await requireAccount('/account/payouts');
  let b = await api<B>('balance', { account_id: a.id });
  if ((await searchParams).back && b.account) { await refreshPayoutAccount(b.account.account_id, a.id); b = await api<B>('balance', { account_id: a.id }); }
  const bank = await api<{ holder: string; last4: string; verified: boolean } | null>('bank', { account_id: a.id });
  const ready = b.account?.payouts_enabled === true;
  // owner rule 2026-11-24: no card processor holds payout accounts; Ajar's team sends each payout by Interac e-Transfer
  let manual = true; try { manual = payments().mode !== 'fake'; } catch { manual = true; }
  return (
    <div className="wrap narrow acct-page">
      <h1>My payouts</h1>
      <ul className="stats" data-testid="balance"><li><strong>{money(b.pending_cents)}</strong> pending</li><li><strong>{money(b.available_cents)}</strong> available</li><li><strong>{money(b.withdrawn_cents)}</strong> withdrawn</li>{b.by_hand_cents ? <li data-testid="by-hand"><strong>{money(b.by_hand_cents)}</strong> came in after a payout, our team sends it to you</li> : null}{b.tips_cents ? <li data-testid="tips"><strong>{money(b.tips_cents)}</strong> in tips, all yours</li> : null}{b.fees_owed_cents ? <li data-testid="fees-owed"><strong>{money(b.fees_owed_cents)}</strong> owed from cash rentals, taken from your next withdrawal</li> : null}</ul>
      <p className="small muted">Pending is money from paid rentals that are not finished yet. It becomes available when a rental closes, after the return window.{b.auto ? ' Available money is paid out by itself.' : ''}
        {b.min_cents ? ` The smallest withdrawal is ${money(b.min_cents)}.` : ''}{b.min_days ? ` One withdrawal every ${b.min_days} days.` : ''}</p>
      <div className="card stack">
        <h2 style={{ marginTop: 0 }}>Payout account</h2>
        {manual ? <p className="note" data-testid="payout-manual">Payouts are sent by Interac e-Transfer to the email on your account, within two business days of a withdrawal or an automatic payout. Keep that email up to date in your profile.</p>
          : ready ? <p className="note ok">Your payout account is set up. Payouts go to the bank account you gave our payment provider.</p>
          : <p className="note">{b.account ? 'Your payout account still needs a few details before money can be sent.' : 'Set up your payout account to get paid. It takes a few minutes with our payment provider; Ajar never sees your bank details.'}</p>}
        {manual ? <>
          <p className="note" data-testid="payout-bank">{bank ? `${bank.holder}, account ending ${bank.last4}. ${bank.verified ? 'Verified: payouts go here once our team approves them.' : 'Our team is checking it with you. Until then we pay you by e-Transfer.'}` : 'Add your Canadian bank account to be paid straight to it. Until then we pay you by e-Transfer.'}</p>
          <Form action={bankSave} submit={bank ? 'Replace bank account' : 'Save bank account'} busyText="Saving" testId="bank-save" className="form">
            <label>Name on the account<input name="holder" required minLength={2} maxLength={120} autoComplete="name" /></label>
            <label>Institution number (3 digits)<input name="institution_no" required inputMode="numeric" pattern="\d{3}" /></label>
            <label>Transit number (5 digits)<input name="transit_no" required inputMode="numeric" pattern="\d{5}" /></label>
            <label>Account number (7 to 12 digits)<input name="account_no" required inputMode="numeric" pattern="[0-9 \-]{7,16}" autoComplete="off" /></label>
          </Form>
          <p className="small muted">We keep the number encrypted and show only the last four digits. A new account is checked by our team before it is used.</p>
        </> : null}
        {manual ? null : <form action={startPayoutSetup} translate="no"><button className={`btn btn--primary ${ready ? 'ghost' : 'amber'}`} data-testid="payout-setup">{ready ? 'Update my payout account' : b.account ? 'Continue setting up' : 'Set up my payout account'}</button></form>}
      </div>
      {!b.auto || b.available_cents > 0 ? <div className="card" style={{ marginTop: 16 }}><Form action={withdraw} submit={`Withdraw ${money(b.available_cents)}`} busyText="Sending" testId="withdraw" /></div> : null}
      <h2>Rentals</h2>
      <p className="small"><a href="/account/payouts/statement.csv" download>Download my statement (spreadsheet)</a> · <Link href="/account/earnings">My earnings by month</Link> · <Link href="/account/statements">My monthly statements</Link></p>
      {b.rows.length ? <div className="scroll" tabIndex={0} role="region" aria-label="Rentals and payouts"><table className="tbl"><thead><tr><th scope="col">Rental</th><th scope="col">Item</th><th scope="col">Ended</th><th scope="col">Rental price</th><th scope="col">Ajar commission</th><th scope="col">You keep</th><th scope="col">State</th></tr></thead><tbody>
        {b.rows.map((r) => <tr key={r.number} data-row={r.number}><td><Link href={`/account/requests/${r.id}`}>{r.number}</Link></td><td>{r.title}</td><td>{day(r.end_date)}</td><td>{money(r.rental_cents)}</td><td>{money(r.commission_cents)}</td><td>{money(r.earnings_cents)}</td><td>{STATE[r.state] ?? r.state}</td></tr>)}</tbody></table></div>
        : <p className="muted">No paid rentals yet.</p>}
    </div>
  );
}
