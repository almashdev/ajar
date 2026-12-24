import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { day, dayRange, money } from '@/lib/format';
import { requireAccount } from '@/server/account';
import { Form } from '@/features/forms/Form';
import type { Card } from '@/server/site';
import { wantedStop } from '@/server/actions/wanted';
import { rfqAccept, rfqClose, rfqCreate, rfqReply } from '@/server/actions/market';
import { todayIso } from '@/lib/dates';

// Quote requests (YP-25): a renter asks listers for a price on a bigger or unusual need and compares the replies; a
// lister answers the requests sent to them. An accepted quote becomes a rental at that price.
export const metadata = privateMeta('Quotes');
interface Reply { id: string; price_cents: number; note: string; status: string; listing: Card; lister: string; rating: { count: number; average: number | null } }
interface Mine { id: string; kind: 'quote' | 'wanted'; stop_key: string; budget_cents: number | null; place: string | null; matches: Array<{ title: string; slug: string }>; number: string; title: string; details: string; quantity: number; start_date: string; end_date: string; delivery: boolean; status: string; expires_at: string; category: string; invited: number; request_id: string | null; replies: Reply[] }
interface Inbox { id: string; number: string; title: string; details: string; quantity: number; start_date: string; end_date: string; delivery: boolean; status: string; expires_at: string; category: string; place: string | null; mine: { price_cents: number; note: string; status: string; listing_id: string } | null }
const STATUS: Record<string, string> = { open: 'Open', accepted: 'Accepted', closed: 'Closed', expired: 'Closed after 7 days', sent: 'Sent', declined: 'Not chosen' };
/** The prices listers sent, side by side. */
function Replies({ q }: { q: Mine }) {
  return (
          <div className="scroll" tabIndex={0} role="region" aria-label={`Quotes for ${q.title}`}><table className="tbl"><thead><tr><th scope="col">Lister</th><th scope="col">Item</th><th scope="col">Price</th><th scope="col">Note</th><th scope="col">Answer</th></tr></thead><tbody>
            {q.replies.map((r) => <tr key={r.id}><td>{r.lister}{r.rating.count ? ` (${Number(r.rating.average).toFixed(1)} of 5)` : ''}</td><td><Link href={`/listing/${r.listing.slug}`}>{r.listing.title}</Link></td><td>{money(r.price_cents)}</td><td>{r.note}</td>
              <td>{q.status === 'open' && r.status === 'sent' ? <Form action={rfqAccept} submit="Accept" variant="sm" className="" confirm={`Accept ${money(r.price_cents)} from ${r.lister}? It becomes a rental for you to sign and pay.`}><input type="hidden" name="id" value={q.id} /><input type="hidden" name="reply_id" value={r.id} /></Form> : STATUS[r.status] ?? r.status}</td></tr>)}
          </tbody></table></div>
  );
}
export default async function Quotes() {
  const a = await requireAccount('/account/quotes');
  const [m, ib] = await Promise.all([api<{ quotes: Mine[]; categories: Array<{ id: string; name: string }>; places: Array<{ id: string; name: string }> }>('rfq_mine', { account_id: a.id }),
    api<{ quotes: Inbox[]; listings: Array<{ id: string; title: string; units: number }> }>('rfq_inbox', { account_id: a.id })]);
  const quotes = m.quotes.filter((q) => q.kind === 'quote'), wanted = m.quotes.filter((q) => q.kind === 'wanted');
  const today = todayIso();
  return (
    <div className="wrap" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>Quotes</h1>
      <p>Need several items, long days or something unusual? Ask once and listers with that kind of item send you a price for the whole rental. Compare them here and accept one: it becomes a rental at that price, and you sign and pay as usual.</p>
      <details className="card" open={!m.quotes.length}><summary>Ask for quotes</summary>
        <Form action={rfqCreate} submit="Send to listers" testId="rfq-new">
          <label className="field"><span>What you need, in a few words</span><input name="title" maxLength={90} required placeholder="Six folding tables for a backyard party" /></label>
          <label className="field"><span>Category</span><select name="category_id" required defaultValue=""><option value="" disabled>Choose</option>{m.categories.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          <label className="field"><span>Pickup area (optional, listers nearby go first)</span><select name="place_id" defaultValue=""><option value="">Anywhere in the GTA</option>{m.places.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          <div className="row"><label className="field"><span>First day</span><input type="date" name="start" min={today} required /></label><label className="field"><span>Last day</span><input type="date" name="end" min={today} /></label><label className="field"><span>How many</span><input type="number" inputMode="numeric" name="quantity" min={1} max={500} defaultValue={1} /></label></div>
          <label className="field"><span>Details: what for, must-haves, anything listers should know</span><textarea name="details" rows={4} minLength={20} maxLength={2000} required /></label>
          <label className="check"><input type="checkbox" name="delivery" value="true" /> I would like it delivered, if the lister offers that</label>
        </Form></details>
      {wanted.length ? <><h2>What I am looking for</h2>{wanted.map((q) => (
        <section key={q.id} className="card stack" data-testid="wanted-mine">
          <h3 style={{ margin: 0 }}>{q.title} <span className="badge">{q.status === 'open' ? 'Watching' : q.status === 'expired' ? 'Days passed' : STATUS[q.status] ?? q.status}</span></h3>
          <p className="small muted">{q.number} · {q.place ?? 'Anywhere'} · {dayRange(q.start_date, q.end_date)}{q.budget_cents ? ` · up to ${money(q.budget_cents)} a day` : ''}</p>
          {q.matches.length ? <p>Matches: {q.matches.map((x, i) => <span key={x.slug}>{i ? ', ' : ''}<Link href={`/listing/${x.slug}`}>{x.title}</Link></span>)}</p> : <p className="muted">No match yet. We email you when one is listed. <Link href={`/shops?q=${encodeURIComponent(q.title)}`}>Ask a rental shop meanwhile</Link>.</p>}
          {q.replies.length ? <Replies q={q} /> : null}
          {q.request_id ? <p><Link href={`/account/requests/${q.request_id}`}>Open the rental</Link></p> : null}
          {q.status === 'open' ? <Form action={wantedStop} submit="Stop looking" variant="ghost sm" className=""><input type="hidden" name="key" value={q.stop_key} /></Form> : null}
        </section>))}</> : null}
      <h2>My quote requests</h2>
      {quotes.length ? quotes.map((q) => (
        <section key={q.id} className="card stack" data-testid="rfq-mine">
          <h3 style={{ margin: 0 }}>{q.title} <span className="badge">{STATUS[q.status] ?? q.status}</span></h3>
          <p className="small muted">{q.number} · {q.category} · {q.quantity} · {dayRange(q.start_date, q.end_date)} · sent to {q.invited} {q.invited === 1 ? 'lister' : 'listers'}{q.status === 'open' ? ` · open until ${day(q.expires_at)}` : ''}</p>
          {q.request_id ? <p><Link href={`/account/requests/${q.request_id}`}>Open the rental</Link></p> : null}
          {q.replies.length ? <Replies q={q} /> : <p className="muted">No quotes yet. They arrive here and by email.</p>}
          {q.status === 'open' ? <Form action={rfqClose} submit="Close this request" variant="ghost sm" className="" confirm="Close it? Listers can no longer quote."><input type="hidden" name="id" value={q.id} /></Form> : null}
        </section>)) : <p className="muted">No quote requests yet.</p>}
      {ib.quotes.length || ib.listings.length ? <>
        <h2>Requests sent to me</h2>
        {ib.quotes.length ? ib.quotes.map((q) => (
          <section key={q.id} className="card stack" data-testid="rfq-inbox">
            <h3 style={{ margin: 0 }}>{q.title} <span className="badge">{STATUS[q.status] ?? q.status}</span></h3>
            <p className="small muted">{q.number} · {q.category}{q.place ? ` · ${q.place}` : ''} · {q.quantity} · {dayRange(q.start_date, q.end_date)}{q.delivery ? ' · delivery asked' : ''}</p>
            <p style={{ whiteSpace: 'pre-line' }}>{q.details}</p>
            {q.status === 'open' && (!q.mine || q.mine.status === 'sent') ? (
              <Form action={rfqReply} submit={q.mine ? 'Change my quote' : 'Send my quote'} variant="sm">
                <input type="hidden" name="id" value={q.id} />
                <label className="field"><span>Listing</span><select name="listing_id" required defaultValue={q.mine?.listing_id ?? ''}><option value="" disabled>Choose</option>{ib.listings.map((l) => <option key={l.id} value={l.id}>{l.title} ({l.units} to rent)</option>)}</select></label>
                <label className="field"><span>Price for the whole rental, all items</span><input name="price" inputMode="decimal" required defaultValue={q.mine ? (q.mine.price_cents / 100).toFixed(2) : ''} /></label>
                <label className="field"><span>Note to the renter (optional)</span><textarea name="note" rows={2} maxLength={2000} defaultValue={q.mine?.note ?? ''} /></label>
              </Form>) : q.mine ? <p>My quote: {money(q.mine.price_cents)} · {STATUS[q.mine.status] ?? q.mine.status}</p> : null}
          </section>)) : <p className="muted">No requests yet. When a renter asks for a price on an item like yours, it arrives here and by email.</p>}
      </> : null}
      {m.quotes.some((q) => q.replies.length > 1) ? <p className="small muted">Tip: compare the listings themselves too. <Link href="/compare">Open the compare page</Link>.</p> : null}
    </div>
  );
}
