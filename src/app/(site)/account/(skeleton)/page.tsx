import Link from 'next/link';
import { MemberGuide } from '@/features/guide-me/Help';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { STATUS_WORDS, REVIEW_WORDS, dayRange, money } from '@/lib/format';
import { requireAccount } from '@/server/account';
import { media, type Card } from '@/server/site';
import { Form } from '@/features/forms/Form';
import { Notice } from '@/features/site/parts';
import { resendVerify, signOut } from '@/server/actions/auth';

export const metadata = privateMeta('My account');
interface Req { id: string; number: string; status: string; start_date: string; end_date: string; subtotal_cents: number; currency: string; title: string; other_first: string }
const tone = (s: string) => (['published', 'confirmed', 'accepted'].includes(s) ? 'ok' : ['declined', 'rejected', 'cancelled', 'expired'].includes(s) ? 'bad' : 'warn');
function Requests({ rows, who }: { rows: Req[]; who: string }) {
  return (
    <div className="scroll" tabIndex={0} role="region" aria-label="Requests"><table className="tbl"><thead><tr><th>Request</th><th>Item</th><th>{who}</th><th>Days</th><th>Rental</th><th>Status</th></tr></thead><tbody>
      {rows.map((r) => <tr key={r.id}><td><Link href={`/account/requests/${r.id}`} data-guide="my-request-open">{r.number}</Link></td><td>{r.title}</td><td>{r.other_first}</td><td>{dayRange(r.start_date, r.end_date)}</td><td>{money(r.subtotal_cents, r.currency)}</td><td><span className={`badge ${tone(r.status)}`}>{STATUS_WORDS[r.status] ?? r.status}</span></td></tr>)}
    </tbody></table></div>
  );
}
export default async function AccountHome({ searchParams }: { searchParams: Promise<{ welcome?: string; lister?: string }> }) {
  const [a, sp] = await Promise.all([requireAccount('/account'), searchParams]);
  const [home, upd, saves] = await Promise.all([api<{ listings: Array<Card & { review_reason: string | null }>; received: Req[]; sent: Req[] }>('account_home', { account_id: a.id }),
    api<{ unread: number }>('updates', { account_id: a.id, limit: 1 }), api<Record<string, number>>('saved_counts', { account_id: a.id })]);
  return (
    <div className="wrap" style={{ paddingTop: 24 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}><h1 style={{ margin: 0 }}>Hi {a.first}</h1>
        <div className="row"><Link className="btn btn--ghost btn--sm ghost sm" href="/account/updates" data-testid="updates-link">Updates{upd.unread ? <span className="count">{upd.unread}</span> : null}</Link><Link className="btn btn--ghost btn--sm ghost sm" href="/account/leads">Leads</Link><Link className="btn btn--ghost btn--sm ghost sm" href="/account/saved">Saved</Link><Link className="btn btn--ghost btn--sm ghost sm" href="/account/company">Business account</Link><Link className="btn btn--ghost btn--sm ghost sm" href="/account/id">My ID</Link><Link className="btn btn--ghost btn--sm ghost sm" href="/account/quotes">Quotes</Link><Link className="btn btn--ghost btn--sm ghost sm" href="/account/wallet">Wallet</Link><Link className="btn btn--ghost btn--sm ghost sm" href="/account/gift-cards">Gift cards</Link><Link className="btn btn--ghost btn--sm ghost sm" href="/account/discounts">My discounts</Link><Link className="btn btn--ghost btn--sm ghost sm" href="/account/orders">Orders</Link><Link className="btn btn--ghost btn--sm ghost sm" href="/account/cart">Cart</Link><Link className="btn btn--ghost btn--sm ghost sm" href="/account/profile">My profile</Link><Link className="btn btn--ghost btn--sm ghost sm" href="/account/privacy">My privacy</Link><MemberGuide /><Form action={signOut} submit="Sign out" variant="ghost sm" className="" /></div></div>
      {sp.welcome ? <Notice kind="ok">Welcome to Ajar. We sent an email to {a.email}: press the button in it to confirm your address.</Notice> : null}
      {sp.lister ? <Notice kind="ok">{a.lister_status === 'approved' ? 'Your lister profile is active.' : 'Thanks. Our team is reviewing your lister profile. You can add items now.'}</Notice> : null}
      {!a.verified ? <div className="note" style={{ marginTop: 14 }}><p>Confirm your email to publish listings. Check your inbox for the email from Ajar.</p><Form action={resendVerify} submit="Send the email again" variant="ghost sm" className="" /></div> : null}
      {a.lister_status === 'pending' ? <Notice>Our team is reviewing your lister profile. Listings go live once it is approved.</Notice> : null}
      {a.lister_status === 'rejected' ? <Notice kind="bad">Your lister profile was not approved. Contact the team if you think this is a mistake.</Notice> : null}

      <h2>My listings</h2>
      <p className="row"><Link className="btn btn--primary amber" href="/account/listings/new" data-guide="list-item">List an item</Link><Link className="btn btn--ghost ghost" href="/account/listings/import">Add many items</Link><Link className="btn btn--ghost ghost" href="/account/calendar">My calendar</Link><Link className="btn btn--ghost ghost" href="/account/payouts">My payouts</Link><Link className="btn btn--ghost ghost" href="/account/earnings">My earnings</Link>{a.lister_status === 'approved' ? <Link className="btn btn--ghost ghost" href="/account/promote">Promote my listings</Link> : null}{a.lister_status === 'approved' ? <Link className="btn btn--ghost ghost" href="/account/store">My store</Link> : null}{a.lister_status === 'approved' ? <Link className="btn btn--ghost ghost" href="/account/plan">My plan</Link> : null}<Link className="btn btn--ghost ghost" href="/account/history">Rental history</Link>{a.lister_status === 'approved' ? <Link className="btn btn--ghost ghost" href="/account/shop">My shop page</Link> : null}{a.lister_status === 'approved' ? <><Link className="btn btn--ghost ghost" href="/account/checklists">My checklists</Link><Link className="btn btn--ghost ghost" href="/account/catalog">List from the catalog</Link><Link className="btn btn--ghost ghost" href="/account/pricing">My pricing</Link><Link className="btn btn--ghost ghost" href="/account/shipping">My shipping</Link><Link className="btn btn--ghost ghost" href="/account/labels">Item labels</Link><Link className="btn btn--ghost ghost" href="/account/scan">Scan a label</Link></> : null}{a.lister_status === 'none' ? <Link className="btn btn--ghost ghost" href="/become-a-lister">Set up my lister profile</Link> : <Link href="/become-a-lister">My lister profile</Link>}</p>
      {home.listings.length ? (
        <ul className="cards list" style={{ marginTop: 14 }}>
          {home.listings.map((l) => (
            <li className="lcard" key={l.id}><Link href={`/account/listings/${l.id}`}>
              <div className="ph">{l.photo ? <img src={media(l.photo.key)} alt="" width={132} height={132} loading="lazy" /> : null}</div>
              <div className="body"><h3>{l.title || 'Untitled draft'}</h3><span><span className={`badge ${tone(l.status)}`}>{STATUS_WORDS[l.status] ?? l.status}</span> {l.price_day_cents ? <span className="price">{money(l.price_day_cents)} <small>a day</small></span> : null}</span>
                {saves[l.id] ? <span className="small muted">Saved by {saves[l.id]} {saves[l.id] === 1 ? 'renter' : 'renters'}</span> : null}{l.status === 'review' && l.review_reason ? <span className="small muted">{REVIEW_WORDS[l.review_reason] ?? ''}</span> : null}{l.status === 'rejected' ? <span className="small muted">{l.review_reason}</span> : null}</div>
            </Link></li>
          ))}
        </ul>
      ) : <p className="muted">Nothing listed yet. Your first listing takes a few minutes.</p>}

      <h2>Requests for my items</h2>
      {home.received.length ? <Requests rows={home.received} who="Renter" /> : <p className="muted">No requests yet. They arrive here and by email.</p>}
      <h2>My rent requests</h2>
      {home.sent.length ? <Requests rows={home.sent} who="Lister" /> : <p className="muted">You have not asked to rent anything yet. <Link href="/rent">Browse rentals</Link>.</p>}
    </div>
  );
}
