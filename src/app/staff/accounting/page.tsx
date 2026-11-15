import { asStaff, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { day, money } from '@/lib/format';
import { acctKeys, acctMode } from '@/integrations/accounting';

// Accounting (YP-39): the connected books, what was pushed and what failed. Paid rentals and sales go as invoices,
// refunds as credit notes and sent payouts as bills to the lister, from the moment the books are connected. Keys are
// server settings only; until the books are connected the monthly XLSX export on Reports is the way in.
interface Row { id: number; kind: string; ref: string; amount_cents: number; currency: string; status: string; tries: number; error: string | null; external_id: string | null; at: string }
interface D { link: { provider: string; status: string; org_name: string | null; connected_at: string; last_push_at: string | null; last_error: string | null; by: string | null } | null; auto: boolean; counts: Record<string, number> | null; rows: Row[] }
const KIND: Record<string, string> = { invoice: 'Rental invoice', sale: 'Sale invoice', refund: 'Credit note', payout: 'Lister bill' };
const STATUS: Record<string, string> = { waiting: 'Waiting', sent: 'In the books', failed: 'Stopped', skipped: 'Entered by hand' };
const NAME: Record<string, string> = { xero: 'Xero', quickbooks: 'QuickBooks' };
export default async function Accounting() {
  const st = await requireStaff('/staff/accounting');
  const d = await asStaff<D>('staff_read', 'accounting');
  const k = d.link;
  const canFix = st.role === 'admin' || st.role === 'finance';
  return (<>
    <h1>Accounting</h1>
    <p className="muted">Paid rentals and sales go to the books as invoices, refunds as credit notes and sent payouts as bills to the lister, every few minutes. Only money from the moment the books were connected is pushed; for anything earlier, use the XLSX export on Reports.</p>
    {k ? <dl className="kv" data-testid="acct-link"><dt>Books</dt><dd>{NAME[k.provider] ?? k.provider}{k.org_name ? ` (${k.org_name})` : ''}</dd>
      <dt>State</dt><dd>{k.status === 'connected' ? (d.auto ? 'Connected and pushing' : 'Connected; pushing is off in Settings') : k.status === 'paused' ? 'Paused' : 'Disconnected'}</dd>
      <dt>Since</dt><dd>{day(k.connected_at)}{k.by ? ` by ${k.by}` : ''}</dd>
      <dt>Server keys</dt><dd>{acctMode() === 'fake' ? 'Test mode: nothing leaves the server' : acctKeys(k.provider) ? 'Set' : 'Not set yet: ask the developer to add them'}</dd>
      <dt>Last push</dt><dd>{k.last_push_at ? day(k.last_push_at) : 'None yet'}</dd>
      {k.last_error ? <><dt>Last problem</dt><dd>{k.last_error}</dd></> : null}</dl>
      : <p className="note">No books are connected. Reports still export every month to XLSX.</p>}
    {st.role === 'admin' ? <>
      <h2>{k && k.status !== 'disconnected' ? 'Change the connection' : 'Connect the books'}</h2>
      <Do name="acct_connect" label="Connect" done="Connected. New payments go to the books from now on.">
        <div className="row"><label className="field"><span>Books</span><select name="provider" defaultValue={k?.provider ?? 'xero'}><option value="xero">Xero</option><option value="quickbooks">QuickBooks</option></select></label>
          <label className="field"><span>Organisation name (as in the books)</span><input name="org_name" maxLength={200} defaultValue={k?.org_name ?? ''} /></label></div></Do>
      {k && k.status === 'connected' ? <Do name="acct_connect" label="Pause pushing" done="Paused. Nothing is pushed until you resume."><input type="hidden" name="action" value="pause" /></Do> : null}
      {k && k.status === 'paused' ? <Do name="acct_connect" label="Resume pushing" done="Resumed. What waited goes in the next run."><input type="hidden" name="action" value="resume" /></Do> : null}
      {k && k.status !== 'disconnected' ? <Do name="acct_connect" label="Disconnect" done="Disconnected."><input type="hidden" name="action" value="disconnect" /></Do> : null}
    </> : null}
    <h2>Pushes</h2>
    <p className="small muted">{['waiting', 'sent', 'failed', 'skipped'].map((s) => `${STATUS[s]}: ${d.counts?.[s] ?? 0}`).join(' · ')}</p>
    <Table label="Pushes" head={['Record', 'Kind', 'Amount', 'State', 'Tries', 'Books id or problem', 'Date']} empty="Nothing pushed yet."
      rows={d.rows.map((r) => [r.ref, KIND[r.kind] ?? r.kind, money(r.amount_cents, r.currency), STATUS[r.status] ?? r.status, String(r.tries), r.external_id ?? r.error ?? '', day(r.at)])} />
    {canFix && d.rows.some((r) => r.status === 'failed') ? <><h2>Fix a stopped push</h2>
      <Do name="acct_retry" label="Retry" done="Queued again for the next run.">
        <label className="field"><span>Record</span><select name="id">{d.rows.filter((r) => r.status === 'failed').map((r) => <option key={r.id} value={String(r.id)}>{r.ref} ({KIND[r.kind]})</option>)}</select></label></Do>
      <Do name="acct_retry" label="Mark as entered by hand" done="Marked. It will not be pushed.">
        <input type="hidden" name="action" value="skip" />
        <label className="field"><span>Record</span><select name="id">{d.rows.filter((r) => r.status === 'failed').map((r) => <option key={r.id} value={String(r.id)}>{r.ref} ({KIND[r.kind]})</option>)}</select></label></Do></> : null}
  </>);
}
