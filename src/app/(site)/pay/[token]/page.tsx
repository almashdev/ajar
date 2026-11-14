import Link from 'next/link';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { isLinkToken, linkTokenHash } from '@almash/kit/payments/paylink.ts';
import { payLinkFacts } from '@almash/kit/payments/flows.ts';
import { api } from '@/lib/db/repo';
import { env } from '@/lib/env';
import { dayRange, money, plural, when } from '@/lib/format';
import { payDb, payments } from '@/integrations/payments';
import { Form } from '@/features/forms/Form';
import { payWithTestCard, settlePayment } from '@/server/actions/pay';
import { StripeCard } from '@/features/pay/StripeCard';

// Sign and pay on one page: what is rented and when, the price in full, the terms (Ajar's and the lister's own), and
// the card. Paying books the rental at once. The link is the key: it expires, and it shows no contact details.
export const metadata = { title: 'Pay for your rental | Ajar', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';
interface V { request_id: string; number: string; title: string; slug: string; start_date: string; end_date: string; hours: string | null; start_at: string | null; units: number; billable_days: number | null; subtotal_cents: number; renter_fee_cents: number; tax_cents: number; total_cents: number;
  deposit_cents: number; currency: string; status: string; lister_terms: string }
export default async function Pay({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ back?: string }> }) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  if (!isLinkToken(token)) notFound();
  const db = await payDb();
  let f = await payLinkFacts(db, token);
  if (!f) notFound();
  // back from the bank's own check (3-D Secure): read the payment again
  if (sp.back && f.status === 'open') { await settlePayment(token); f = (await payLinkFacts(db, token)) ?? f; }
  const v = await api<V | null>('pay_view', { token_sha256: await linkTokenHash(token) });
  if (!v) notFound();
  const { adapter, mode } = payments();
  const total = money(v.total_cents, v.currency);
  const intent = f.status === 'open' && f.intent_id ? await adapter.retrieveIntent(f.intent_id).catch(() => null) : null;
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <h1>{f.status === 'paid' ? 'You are booked' : 'Pay for your rental'}</h1>
      <div className="card stack">
        <dl className="kv">
          <dt>Item</dt><dd><Link href={`/listing/${v.slug}`}>{v.title}</Link></dd>
          <dt>{v.hours ? 'When' : 'Days'}</dt><dd>{v.hours && v.start_at ? `${when(v.start_at)}, ${plural(Number(v.hours), 'hour')}` : `${dayRange(v.start_date, v.end_date)} (${plural(v.billable_days ?? 1, 'day')})`}{v.units > 1 ? `, ${v.units} items` : ''}</dd>
          <dt>Rental</dt><dd>{money(v.subtotal_cents, v.currency)}</dd><dt>Service fee</dt><dd>{money(v.renter_fee_cents, v.currency)}</dd>{v.tax_cents ? <><dt>Tax</dt><dd>{money(v.tax_cents, v.currency)}</dd></> : null}
          <dt><strong>Total</strong></dt><dd><strong>{total}</strong></dd>
          {v.deposit_cents ? <><dt>Deposit hold</dt><dd>{money(v.deposit_cents, v.currency)}, held on this card the morning of pickup and released after the return. It is a hold, never a charge, unless a damage claim is approved.</dd></> : null}
        </dl>
      </div>
      {f.status === 'paid' ? (
        <div className="note ok" role="status" data-testid="paid"><p><strong>Paid: {total}.</strong> Rental {v.number} is confirmed. A receipt is on its way by email, and the lister has been told.</p><p><Link className="btn" href={`/account/requests/${v.request_id}`}>Open my rental</Link></p></div>
      ) : f.status !== 'open' ? (
        <div className="note" role="status"><p>This payment link is no longer open. Start again from your rental.</p><p><Link className="btn" href={`/account/requests/${v.request_id}`}>Open my rental</Link></p></div>
      ) : (
        <>
          <h2>Terms</h2>
          <div className="card stack"><p className="small">By paying you agree to the <Link href="/terms">Ajar terms</Link>: you return the item on time and in the condition you got it, and you are responsible for loss or damage while you have it.</p>
            {/* both sets of terms are always named, so the renter knows when the lister added none */}
            <p className="small"><strong>The lister's own terms</strong></p>{v.lister_terms ? <p className="small" style={{ whiteSpace: 'pre-line' }}>{v.lister_terms}</p> : <p className="small muted">The lister has added no terms of their own.</p>}</div>
          <h2>Card</h2>
          {mode === 'fake' ? (
            <div className="card"><Form action={payWithTestCard} submit={`Pay ${total}`} busyText="Paying" testId="pay-form"><input type="hidden" name="token" value={token} />
              <label className="field"><span>Test card</span><select name="card" defaultValue="4242424242424242"><option value="4242424242424242">Visa, approved</option><option value="4000000000000002">Declined</option><option value="4000000000009995">Not enough funds</option></select><small>Test mode: no real card is charged.</small></label></Form></div>
          ) : env('NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY') && intent?.clientSecret ? (
            <div className="card"><StripeCard publishableKey={env('NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY')!} clientSecret={intent.clientSecret} token={token} total={total} nonce={nonce} /></div>
          ) : <p className="note bad" role="alert">Card payments are not switched on yet. Our team will send you a way to pay.</p>}
          <p className="small muted">Your card details go straight to our payment provider. Ajar never sees or stores the card number.</p>
        </>
      )}
    </div>
  );
}
