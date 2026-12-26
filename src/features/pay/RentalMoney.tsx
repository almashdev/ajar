import Link from 'next/link';
import { api } from '@/lib/db/repo';
import { day, money, plural } from '@/lib/format';
import { Form } from '@/features/forms/Form';
import { idStep } from '@/features/rentals/next';
import { startPayment } from '@/server/actions/pay';
import { cashReceived } from '@/server/actions/money';

// How a rental is paid (YP-31 monthly, YP-32 cash at pickup, YP-33 wallet credit): the renter's choices before paying,
// the monthly schedule after, and the lister's "cash received". The database decides what is allowed; this shows it.
export interface Money { role: 'renter' | 'lister'; status: string; plan: string; mode: string | null; wallet_cents: number; cash_received_at: string | null; total_cents: number | null; currency: string; deposit_cents: number;
  fee_cents: number | null; wallet_balance_cents: number; wallet_min_card_cents: number; monthly: boolean; months: number; pickup: boolean;
  id?: { on: boolean; ok: boolean; short?: { rental_ends: string } | null; current: { status: string } | null } | null;
  company: { name: string; offer?: boolean; net_days?: number; invoice?: string | null; due_on?: string | null; invoice_status?: string | null } | null; instalments: Array<{ seq: number; due_on: string; amount_cents: number; status: string }> }
const INST: Record<string, string> = { due: 'Due', paid: 'Paid', failed: 'Declined, tried again', cancelled: 'Not needed' };
export const rentalMoney = (accountId: string, id: string) => api<Money | null>('rental_money', { account_id: accountId, id });

/** The pay form: in full, monthly or cash at pickup, with the wallet credit used first. */
export function PayChoice({ id, m }: { id: string; m: Money }) {
  const total = m.total_cents ?? 0;
  const credit = Math.max(Math.min(m.wallet_balance_cents, total - m.wallet_min_card_cents), 0);
  const many = m.monthly || m.pickup || Boolean(m.company?.offer);
  // ID checks: a rental is paid only once the renter's ID is approved, and valid until the rental ends
  const idIs = idStep(m.id);
  if (idIs) return (
    <div className="note" data-testid="id-needed"><p>{idIs === 'wait' ? 'Your ID is being checked. You can pay as soon as it is approved; we email you.' : idIs === 'short' ? `Your ID runs out before your rental ends on ${day(m.id?.short?.rental_ends ?? null)}. Add one that is valid until then.` : 'Verify your ID once before paying. It takes a minute; our team checks it within a few hours.'}</p>
      {idIs === 'wait' ? null : <p><Link className="btn btn--primary amber" href="/account/id">{idIs === 'short' ? 'Add my ID' : 'Verify my ID'}</Link></p>}</div>);
  return (
    <Form action={startPayment} submit="Sign and pay" busyText="Opening" className="stack" variant="amber" testId="pay-choice">
      <input type="hidden" name="id" value={id} />
      {many ? <fieldset className="stack"><legend>How would you like to pay?</legend>
        <label className="check"><input type="radio" name="plan" value="full" defaultChecked /> <span><strong>All now by card</strong> {money(total - credit, m.currency)}</span></label>
        {m.monthly ? <label className="check"><input type="radio" name="plan" value="monthly" /> <span><strong>Monthly by card</strong> {plural(m.months, 'payment')}, about {money(Math.round((total - credit) / m.months), m.currency)} each, the first today</span></label> : null}
        {m.pickup ? <label className="check"><input type="radio" name="plan" value="pickup" /> <span><strong>Cash at pickup</strong> {money(total, m.currency)} to the lister. You save a card now (nothing is charged){m.deposit_cents ? ' for the deposit hold' : ''}.</span></label> : null}
        {m.company?.offer ? <label className="check"><input type="radio" name="plan" value="invoice" /> <span><strong>Bill my company</strong> {money(total, m.currency)} on {m.company.name}&rsquo;s next monthly invoice, due in {m.company.net_days ?? 30} days. You save a card now (nothing is charged){m.deposit_cents ? ' for the deposit hold' : ''}.</span></label> : null}
      </fieldset> : null}
      {credit > 0 ? <label className="check"><input type="checkbox" name="use_wallet" value="true" defaultChecked /> <span>Use {money(credit, m.currency)} of my wallet credit (card payments only)</span></label> : <input type="hidden" name="use_wallet" value="false" />}
    </Form>
  );
}

/** After booking: what was paid how, the schedule, and the lister's cash button. */
export function MoneyFacts({ id, m }: { id: string; m: Money }) {
  if (!['confirmed', 'active', 'returned', 'closed', 'cancelled'].includes(m.status)) return null;
  const cash = m.plan === 'pickup', billed = m.plan === 'invoice' && m.company;
  if (!cash && !billed && !m.instalments.length && !m.wallet_cents) return null;
  return (
    <div className="card stack" data-testid="money-facts">
      <h2 className="h3">Payment</h2>
      {m.wallet_cents ? <p className="small">{money(m.wallet_cents, m.currency)} was paid from {m.role === 'renter' ? 'your' : 'the renter\'s'} wallet credit.</p> : null}
      {cash ? <p className="small">{m.cash_received_at ? `Paid in cash at pickup, confirmed ${day(m.cash_received_at)}.` : `Paid in cash at pickup: ${money(m.total_cents ?? 0, m.currency)}.`}
        {m.role === 'lister' && m.fee_cents ? ` Ajar's share, ${money(m.fee_cents, m.currency)}, comes out of your next withdrawal.` : ''}</p> : null}
      {billed ? <p className="small">Billed to {m.company!.name} {m.company!.invoice ? `on invoice ${m.company!.invoice}${m.company!.invoice_status === 'paid' ? ', paid' : `, due ${day(m.company!.due_on ?? null)}`}` : 'on its next monthly invoice'}.
        {m.role === 'lister' ? ' Your earnings are paid out once the company pays and the rental closes.' : ''}</p> : null}
      {cash && m.role === 'lister' && !m.cash_received_at && m.status !== 'cancelled' ? (
        <Form action={cashReceived} submit="Cash received" busyText="Saving" className="" testId="cash-received" confirm={`Confirm you received ${money(m.total_cents ?? 0, m.currency)} in cash?`}>
          <input type="hidden" name="id" value={id} />
        </Form>) : null}
      {m.instalments.length ? <table className="table small"><caption className="muted">Monthly payments</caption><thead><tr><th scope="col">Payment</th><th scope="col">Date</th><th scope="col">Amount</th><th scope="col">State</th></tr></thead>
        <tbody>{m.instalments.map((i) => <tr key={i.seq}><td>{i.seq}</td><td>{day(i.due_on)}</td><td>{money(i.amount_cents, m.currency)}</td><td>{INST[i.status] ?? i.status}</td></tr>)}</tbody></table> : null}
    </div>
  );
}
