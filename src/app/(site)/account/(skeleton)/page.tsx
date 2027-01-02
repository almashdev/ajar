import Link from 'next/link';
import { MemberGuide } from '@/features/guide-me/Help';
import { privateMeta } from '@/features/account/AuthShell';
import { AccountMenu } from '@/features/account/AccountNav';
import { DataChecks } from '@/features/account/Notices';
import type { ProgramTerms } from '@/features/people/words';
import { needsNow, type Req } from '@/features/account/now';
import { api } from '@/lib/db/repo';
import { todayToronto } from '@/features/games/rules';
import { STATUS_WORDS, REVIEW_WORDS, dayRange, money, plural, perDay } from '@/lib/format';
import { requireAccount } from '@/server/account';
import { accountChecks, unreadUpdates } from '@/server/account-state';
import { media, type Card } from '@/server/site';
import { Form } from '@/features/forms/Form';
import { Doorway } from '@/features/site/CatIcon';
import { Empty } from '@/features/site/Empty';
import { Notice } from '@/features/site/parts';
import { Owed } from '@/features/pay/OwedList';
import { stillToPay } from '@/server/owed';
import { resendVerify } from '@/server/actions/auth';

// The account home: what needs you now, then your rentals, then your listings, then everything else in groups. A person
// who only rents sees no lister tools, just one invitation to lend.
export const metadata = privateMeta('My account');
const tone = (s: string) => (['published', 'confirmed', 'accepted', 'active'].includes(s) ? 'ok' : ['declined', 'rejected', 'cancelled', 'expired'].includes(s) ? 'bad' : 'warn');
const SHOW = 5;
function Requests({ rows, mine }: { rows: Req[]; mine: boolean }) {
  const row = (r: Req) => (
    <li key={r.id}><span className="rq-t"><b>{r.title}</b><small>{mine ? 'From' : 'For'} {r.other_first} · {dayRange(r.start_date, r.end_date)} · {money(r.subtotal_cents, r.currency)}</small></span>
      <span className={`badge ${tone(r.status)}`}>{STATUS_WORDS[r.status] ?? r.status}</span><Link href={`/account/requests/${r.id}`} data-guide="my-request-open">{r.number}</Link></li>);
  return (
    <>
      <ul className="rq">{rows.slice(0, SHOW).map(row)}</ul>
      {rows.length > SHOW ? <details className="more"><summary>Show {rows.length - SHOW} more</summary><ul className="rq">{rows.slice(SHOW).map(row)}</ul></details> : null}
    </>
  );
}
export default async function AccountHome({ searchParams }: { searchParams: Promise<{ welcome?: string; lister?: string }> }) {
  const [a, sp] = await Promise.all([requireAccount('/account'), searchParams]);
  const [home, unread, saves, checks, owed, terms] = await Promise.all([api<{ listings: Array<Card & { review_reason: string | null }>; received: Req[]; sent: Req[] }>('account_home', { account_id: a.id }),
    unreadUpdates(a.id), api<Record<string, number>>('saved_counts', { account_id: a.id }), accountChecks(a.id), stillToPay(a.id), a.lister_status === 'approved' ? api<ProgramTerms>('program_terms', { account_id: a.id }) : null]);
  const lends = a.lister_status !== 'none' || home.listings.length > 0;
  // a rental to sign and pay is under Still to pay, once
  const now = needsNow(home.received, home.sent, todayToronto()).filter((n) => !owed.some((o) => o.href === `${n.href}#pay`));
  const live = home.listings.filter((l) => l.status === 'published').length;
  return (
    <div className="wrap acct-page">
      <div className="acct-head"><h1>Hi {a.first}</h1>
        <div className="row"><Link className="btn btn--ghost btn--sm ghost sm" href="/account/updates" data-testid="updates-link">Updates{unread ? <span className="count">{unread}</span> : null}</Link><MemberGuide /></div></div>
      {sp.welcome ? <Notice kind="ok">Welcome to Ajar. We sent an email to {a.email}: press the button in it to confirm your address.</Notice> : null}
      {sp.lister ? <Notice kind="ok">{a.lister_status === 'approved' ? 'Your lister profile is active.' : 'Thanks. Our team is reviewing your lister profile. You can add items now.'}</Notice> : null}
      {!sp.lister && a.lister_status === 'pending' ? <Notice>Our team is reviewing your lister profile. Listings go live once it is approved.</Notice> : null}
      {a.lister_status === 'rejected' ? <Notice kind="bad">Your lister profile was not approved. Contact the team if you think this is a mistake.</Notice> : null}

      <Owed rows={owed} />
      <section aria-labelledby="now-h" data-testid="needs-now">
        <h2 id="now-h">Needs you now</h2>
        {now.length ? <ul className="now">{now.map((n) => <li key={n.id} className="hot"><span><b>{n.title}</b><small>{n.detail}</small></span><Link className="btn btn--primary btn--sm sm" href={n.href}>{n.action}</Link></li>)}</ul> : null}
        {!a.verified ? <ul className="now"><li className="need"><span><b>Confirm your email</b><small>Press the button in the email from Ajar at {a.email}. You need it to publish a listing.</small></span><Form action={resendVerify} submit="Send it again" variant="ghost sm" className="" /></li></ul> : null}
        {terms?.asked ? <ul className="now" data-testid="terms-asked"><li className="need"><span><b>{terms.state === 'again' ? 'The program terms changed' : 'Sign the program terms'}</b><small>{terms.state === 'again' ? 'Read the new ones and sign again.' : 'The terms between you and Ajar for renting out your items.'}</small></span><Link className="btn btn--primary btn--sm sm" href="/account/lister-terms">Read and sign</Link></li></ul> : null}
        {checks.length ? <DataChecks checks={checks} /> : null}
        {!now.length && !checks.length && !terms?.asked && a.verified && !owed.length ? <p className="all-clear"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>All clear. Nothing is waiting for you.</p> : null}
      </section>

      {lends ? <section aria-labelledby="in-h"><h2 id="in-h">Requests for my items</h2>
        {home.received.length ? <Requests rows={home.received} mine={false} /> : <p className="muted">No requests yet. They arrive here and by email.</p>}</section> : null}
      <section aria-labelledby="out-h"><h2 id="out-h">My rent requests</h2>
        {home.sent.length ? <Requests rows={home.sent} mine /> : lends ? <p className="muted">You have not asked to rent anything yet. <Link href="/rent">Browse rentals</Link>.</p>
          : <Empty title="Nothing rented yet" action={<Link className="btn btn--primary" href="/rent">Browse rentals</Link>}><p>Find something nearby, pick your days and send a request. Sending a request is free.</p></Empty>}</section>

      {lends ? <section aria-labelledby="mine-h">
        <div className="sec-head"><h2 id="mine-h">My listings{home.listings.length ? <small>{live} live of {home.listings.length}</small> : null}</h2><Link className="btn btn--primary btn--sm amber sm" href="/account/listings/new" data-guide="list-item">List an item</Link></div>
        {home.listings.length ? (
          <ul className="mine">
            {home.listings.map((l) => (
              <li key={l.id}><Link href={`/account/listings/${l.id}`}>
                <span className="ph">{l.photo ? <img src={media(l.photo.key)} alt="" width={72} height={72} loading="lazy" /> : <Doorway id={l.category_id} size={36} />}</span>
                <span className="mine-t"><b>{l.title || 'Untitled draft'}</b>
                  <small>{[l.price_day_cents ? perDay(l.price_day_cents, l.category_id, l.currency ?? 'CAD') : 'No price yet', saves[l.id] ? `saved by ${plural(saves[l.id]!, 'renter')}` : ''].filter(Boolean).join(' · ')}</small>
                  {l.status === 'review' && l.review_reason ? <small>{REVIEW_WORDS[l.review_reason] ?? ''}</small> : null}{l.status === 'rejected' ? <small>{l.review_reason}</small> : null}</span>
                <span className={`badge ${tone(l.status)}`}>{STATUS_WORDS[l.status] ?? l.status}</span>
              </Link></li>
            ))}
          </ul>
        ) : <Empty title="Nothing listed yet"><p>Your first listing takes a few minutes from your phone.</p></Empty>}
      </section> : <section className="band" aria-labelledby="lend-h"><h2 id="lend-h">Own something that sits unused?</h2><p>List it in a few minutes. You set the price and say yes or no to every request.</p>
        <p className="row"><Link className="btn btn--primary amber" href="/account/listings/new" data-guide="list-item">List an item</Link><Link href="/list-your-items">See what it could earn</Link></p></section>}
      <AccountMenu status={a.lister_status} unread={unread} />
    </div>
  );
}
