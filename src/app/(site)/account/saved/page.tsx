import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { money } from '@/lib/format';
import { media } from '@/server/site';
import { requireAccount } from '@/server/account';
import { Form } from '@/features/forms/Form';
import { savedAlerts, toggleSaved } from '@/server/actions/trust';

// Saved listings (YP-22): the renter's list, and opt-in emails when one drops its price or is back to rent.
export const metadata = privateMeta('Saved listings');
interface S { alerts: boolean; listings: Array<{ id: string; slug: string; title: string; status: string; price_day_cents: number | null; price_hour_cents: number | null; photo: string | null }> }
export default async function Saved() {
  const a = await requireAccount('/account/saved');
  const m = await api<S>('saved_mine', { account_id: a.id });
  return (
    <div className="wrap" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>Saved listings</h1>
      <div className="card row" style={{ justifyContent: 'space-between' }}><p style={{ margin: 0 }}>{m.alerts ? 'We email you when a saved listing drops its price or is back to rent.' : 'Want an email when a saved listing drops its price or is back to rent?'}</p>
        <Form action={savedAlerts} submit={m.alerts ? 'Turn emails off' : 'Turn emails on'} variant="ghost sm" className="" testId="saved-alerts"><input type="hidden" name="on" value={String(!m.alerts)} /></Form></div>
      {m.listings.length ? <ul className="cards list" style={{ marginTop: 14 }} data-testid="saved-list">{m.listings.map((l) => (
        <li className="lcard" key={l.id}><Link href={`/listing/${l.slug}`}><div className="ph">{l.photo ? <img src={media(l.photo)} alt="" width={132} height={132} loading="lazy" /> : null}</div>
          <div className="body"><h3>{l.title}</h3><span>{l.status === 'published' ? <span className="price">{l.price_day_cents ? <>{money(l.price_day_cents)} <small>a day</small></> : <>{money(l.price_hour_cents)} <small>an hour</small></>}</span> : <span className="badge">Not available right now</span>}</span></div></Link>
          <Form action={toggleSaved} submit="Remove" variant="ghost sm" className=""><input type="hidden" name="slug" value={l.slug} /></Form></li>))}</ul>
        : <p className="muted">Nothing saved yet. Press Save on any listing to keep it here. <Link href="/rent">Browse rentals</Link>.</p>}
    </div>
  );
}
