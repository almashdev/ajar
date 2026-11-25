import Link from 'next/link';
import { headers } from 'next/headers';
import { linkTokenHash } from '@almash/kit/payments/paylink.ts';
import { prepareContent, CONSENT_TEXT, type Block } from '@almash/kit/esign/content.ts';
import { api } from '@/lib/db/repo';
import { env } from '@/lib/env';
import { dayRange, money, plural } from '@/lib/format';
import { payments } from '@/integrations/payments';
import { esign } from '@/integrations/esign';
import { Form } from '@/features/forms/Form';
import { payWithTestCard, signRentalTerms } from '@/server/actions/pay';
import { StripeCard } from '@/features/pay/StripeCard';
import { ETransferPay } from '@/features/pay/ETransferPay';

// One checkout for rentals from several listers (YP-37): every rental in the cart, its own terms signed one by one,
// then one card payment for the sum. Each rental keeps its own deposit hold, cancellation and payout.
export interface CartView { number: string; status: string; total_cents: number; currency: string; signed: boolean;
  lines: Array<{ id: string; number: string; title: string; slug: string; start_date: string; end_date: string; units: number; total_cents: number; deposit_cents: number; status: string; signed: boolean; lister_terms: string }> }
export async function CartPay({ token, status, intentId, cv }: { token: string; status: string; intentId: string | null; cv: CartView }) {
  const { adapter, mode, provider } = payments();
  const total = money(cv.total_cents, cv.currency);
  const intent = status === 'open' && intentId ? await adapter.retrieveIntent(intentId).catch(() => null) : null;
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  const deposits = cv.lines.reduce((s, l) => s + (l.deposit_cents || 0), 0);
  const unsigned = cv.lines.filter((l) => l.status === 'accepted' && !l.signed);
  let terms: { blocks: Block[]; sha: string; signer: string; number: string; title: string } | null = null;
  if (status === 'open' && !cv.signed) {
    const t = await api<{ number: string; fields: Record<string, string>; signer_name: string }>('terms_begin', { token_sha256: await linkTokenHash(token) }).catch(() => null);
    const ag = t ? await (await esign()).rpc<{ title: string; version: number; body: string } | null>('agreement_current', { p_kind: 'rental_terms' }) : null;
    if (t && ag) { const c = await prepareContent(ag, t.fields); terms = { blocks: c.blocks, sha: c.contentSha256, signer: t.signer_name, number: t.number, title: cv.lines.find((l) => l.number === t.number)?.title ?? '' }; }
  }
  const signedCount = cv.lines.length - unsigned.length;
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <h1>{status === 'paid' ? 'You are booked' : `Pay for ${plural(cv.lines.length, 'rental')}`}</h1>
      <ul className="stack" style={{ listStyle: 'none', padding: 0 }} data-testid="cart-lines">
        {cv.lines.map((l) => <li key={l.id} className="card"><p className="row"><strong><Link href={`/listing/${l.slug}`}>{l.title}</Link></strong>{l.signed ? <span className="badge ok">Terms signed</span> : null}</p>
          <dl className="kv"><dt>Days</dt><dd>{dayRange(l.start_date, l.end_date)}{l.units > 1 ? `, ${l.units} items` : ''}</dd><dt>Rental {l.number}</dt><dd>{money(l.total_cents, cv.currency)}</dd>
            {l.deposit_cents ? <><dt>Deposit hold</dt><dd>{money(l.deposit_cents, cv.currency)}</dd></> : null}</dl></li>)}
      </ul>
      <div className="card"><dl className="kv"><dt>Cart</dt><dd>{cv.number}</dd><dt><strong>Total today</strong></dt><dd><strong>{total}</strong></dd>
        {deposits ? <><dt>Deposit holds</dt><dd>{money(deposits, cv.currency)} in all, each held on this card the morning of its pickup and released after its return. Holds are never charges unless a damage claim is approved.</dd></> : null}</dl></div>
      {status === 'paid' ? (
        <div className="note ok" role="status" data-testid="paid"><p><strong>Paid: {total}.</strong> Every rental above is confirmed. A receipt for each is on its way, and each lister has been told.</p><p><Link className="btn" href="/account">Open my rentals</Link></p></div>
      ) : status !== 'open' ? (
        <div className="note" role="status"><p>This payment link is no longer open. Start again from your cart.</p><p><Link className="btn" href="/account/cart">Open my cart</Link></p></div>
      ) : terms ? (
        <>
          <h2>Step 1 of 2: sign the rental terms ({signedCount + 1} of {cv.lines.length})</h2>
          <p className="small">Each rental has its own terms with its own lister. These are for <strong>{terms.title}</strong> ({terms.number}).</p>
          <div className="card stack terms-doc" data-testid="terms">{terms.blocks.map((b, i) => b.t === 'title' ? <h3 key={i}>{b.text}</h3> : b.t === 'h' ? <h4 key={i}>{b.text}</h4> : b.t === 'li' ? <p key={i} className="small">&bull; {b.text}</p> : <p key={i} className="small" style={{ whiteSpace: 'pre-line' }}>{b.text}</p>)}</div>
          <div className="card"><Form action={signRentalTerms} submit={unsigned.length > 1 ? 'Sign and go to the next rental' : 'Sign and continue to payment'} busyText="Signing" testId="sign-form"><input type="hidden" name="token" value={token} /><input type="hidden" name="content_sha256" value={terms.sha} />
            <label className="field"><span>Type your full name to sign</span><input type="text" name="signed_name" autoComplete="name" maxLength={120} required /><small>As it appears above: {terms.signer}.</small></label>
            <label className="check"><input type="checkbox" name="consent" required /> <span>{CONSENT_TEXT}</span></label></Form></div>
          <p className="small muted">You and each lister get the signed copy by email. Nothing is charged until step 2.</p>
        </>
      ) : !cv.signed ? (
        <p className="note bad" role="alert">The rental terms could not be shown. Try again in a moment, or contact our team.</p>
      ) : (
        <>
          <p className="note ok small" data-testid="terms-signed">The terms of every rental are signed.</p>
          <h2>Step 2 of 2: pay by card</h2>
          {mode === 'fake' ? (
            <div className="card"><Form action={payWithTestCard} submit={`Pay ${total}`} busyText="Paying" testId="pay-form"><input type="hidden" name="token" value={token} />
              <label className="field"><span>Test card</span><select name="card" defaultValue="4242424242424242"><option value="4242424242424242">Visa, approved</option><option value="4000000000000002">Declined</option></select><small>Test mode: no real card is charged.</small></label></Form></div>
          ) : provider === 'helcim' && intent?.clientSecret ? (
            <div className="card"><StripeCard provider="helcim" publishableKey="" clientSecret={intent.clientSecret} token={token} total={total} /></div>
          ) : provider === 'stripe' && env('NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY') && intent?.clientSecret ? (
            <div className="card"><StripeCard publishableKey={env('NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY')!} clientSecret={intent.clientSecret} token={token} total={total} nonce={nonce} /></div>
          ) : provider === 'off' ? <ETransferPay reference={cv.number} amountCents={cv.total_cents} currency={cv.currency} what="your rentals" />
          : <p className="note bad" role="alert">The card form could not be shown. Reload the page in a moment.</p>}
          <p className="small muted">Your card details go straight to our payment provider. Ajar never sees or stores the card number. The card is kept on file for the deposit holds.</p>
        </>
      )}
    </div>
  );
}
