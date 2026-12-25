import { asStaff, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { day, money } from '@/lib/format';

// Renter wallets (YP-33): who holds credit, every movement, and credit given by Finance or Admin (gifts, money paid
// back, corrections). Credit above the limit setting is given by an Admin; the member is emailed each time.
interface E { id: string; amount_cents: number; kind: string; note: string; at: string; number: string | null; name: string; by: string | null }
const KIND: Record<string, string> = { refund: 'Refund', gift: 'Gift', reimbursement: 'Paid back', spent: 'Spent', returned: 'Back from a cancellation', adjust: 'Correction', gift_card: 'Gift card' };
interface Gift { id: string; last4: string; number: string; buyer: string; for: string; amount_cents: number; status: string; send_on: string; sent_at: string | null; used_by: string | null; used_at: string | null; void_reason: string | null }
const GIFT: Record<string, string> = { active: 'Not used yet', used: 'Used', voided: 'Cancelled' };
export default async function Wallets() {
  const st = await requireStaff('/staff/wallet');
  const [d, g] = await Promise.all([ asStaff<{ total_cents: number; accounts: Array<{ id: string; name: string; email: string; balance_cents: number }>; entries: E[] }>('staff_read', 'wallet'),
    asStaff<{ outstanding_cents: number; sold_cents: number; rows: Gift[] }>('staff_read', 'gift_cards')]);
  const can = st.role === 'admin' || st.role === 'finance';
  return (<>
    <h1>Wallets</h1>
    <p className="muted">Credit members hold on Ajar: {money(d.total_cents)} in all. Members choose on their wallet page whether refunds go to the card or the wallet; credit is spent first at checkout.</p>
    {st.role === 'admin' || st.role === 'finance' ? <><h2>Give credit</h2>
      <Do name="wallet_credit" label="Add the credit" done="Added. The member has been emailed.">
        <label className="field"><span>Member email</span><input type="email" name="email" required /></label>
        <div className="row"><label className="field"><span>Amount in dollars</span><input name="amount" inputMode="decimal" required /></label>
          <label className="field"><span>Kind</span><select name="kind" defaultValue="gift"><option value="gift">Gift</option><option value="reimbursement">Paid back</option><option value="adjust">Correction (may be below zero)</option></select></label></div>
        <label className="field"><span>Reason the member reads</span><input name="note" maxLength={300} required /></label></Do></> : null}
    <h2>Balances</h2>
    <Table label="Wallet balances" head={['Member', 'Email', 'Balance']} rows={d.accounts.map((a) => [a.name, a.email, money(a.balance_cents)])} empty="No member holds credit." />
    <h2>Gift cards</h2>
    <p className="muted">Sold: {money(g.sold_cents)}. Not used yet: {money(g.outstanding_cents)}. A card never expires.</p>
    <Table label="Gift cards" empty="No gift card sold yet." head={['Card', 'From and for', 'Amount', 'State', '']} rows={g.rows.map((x) => [<span key="c">{x.number}<br /><span className="small muted">ending {x.last4}</span></span>, `${x.buyer} for ${x.for}`, money(x.amount_cents),
      <span key="s">{GIFT[x.status] ?? x.status}<br /><span className="small muted">{x.used_at ? `${x.used_by}, ${day(x.used_at)}` : x.void_reason ?? (x.sent_at ? `sent ${day(x.sent_at)}` : `goes out ${day(x.send_on)}`)}</span></span>,
      can && x.status === 'active' ? <Do key="v" name="gift_card_void" values={{ id: x.id }} label="Cancel the card" done="Cancelled. A task tells Finance to give the money back." variant="ghost sm"><label className="field"><span>Why</span><input name="reason" minLength={3} maxLength={300} required /></label></Do> : ''])} />
    <h2>Newest movements</h2>
    <Table label="Wallet movements" head={['Date', 'Member', 'What', 'Amount', 'By']} rows={d.entries.map((e) => [day(e.at), e.name, `${KIND[e.kind] ?? e.kind}${e.number ? ` (${e.number})` : ''}: ${e.note}`, money(e.amount_cents), e.by ?? ''])} />
  </>);
}
