import Link from 'next/link';
import { notFound } from 'next/navigation';
import { isLinkToken, linkTokenHash } from '@almash/kit/src/payments/paylink.ts';
import { payLinkFacts, payLinkNow } from '@almash/kit/src/payments/flows.ts';
import { api } from '@/lib/db/repo';
import { env } from '@/lib/env';
import { dayRange, money, plural, when } from '@/lib/format';
import { payDb, payments } from '@/integrations/payments';
import { Form } from '@/features/forms/Form';
import { payWithTestCard, settlePayment, signRentalTerms } from '@/server/actions/pay';
import { prepareContent, CONSENT_TEXT, type Block } from '@almash/kit/src/esign/content.ts';
import { esign } from '@/integrations/esign';
import { AirwallexCard } from '@/features/pay/AirwallexCard';
import { Protection } from '@/features/listing/Protection';
import { ETransferPay } from '@/features/pay/ETransferPay';
import { PurchasePay, type PurchaseView } from '@/features/pay/PurchasePay';
import { CartPay, type CartView } from '@/features/pay/CartPay';
import { brandName, brandedMeta } from '@/server/store';
import { currentAccount } from '@/server/account';
import { holdWords, type Ready } from '@/features/rentals/deposit';

// Sign and pay on one page: what is rented and when, the price in full, the terms (Ajar's and the lister's own), and
// the card. Paying books the rental at once. The link is the key: it expires, and it shows no contact details.
export const generateMetadata = brandedMeta('Pay for your rental');
export const dynamic = 'force-dynamic';
interface V { request_id: string; number: string; title: string; slug: string; start_date: string; end_date: string; hours: string | null; start_at: string | null; units: number; billable_days: number | null; subtotal_cents: number; renter_fee_cents: number; tax_cents: number; total_cents: number;
  deposit_cents: number; currency: string; status: string; lister_terms: string; plan: 'full' | 'monthly' | 'pickup' | 'invoice' | 'deposit'; wallet_cents: number; today_cents: number; months: number | null; month_cents: number | null; sent: boolean }
export default async function Pay({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ back?: string }> }) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  if (!isLinkToken(token)) notFound();
  const db = await payDb();
  let f = await payLinkFacts(db, token);
  if (!f) notFound();
  // back from the bank's own check (3-D Secure): read the payment again
  if (sp.back && f.status === 'open') { await settlePayment(token); f = (await payLinkFacts(db, token)) ?? f; }
  // the card form, opened again when it was over, so a page opened hours later still takes the payment; one that went
  // through while nobody looked is booked here
  const now = await payLinkNow(payments().adapter, db, token, f, () => settlePayment(token));
  f = now.facts;
  const v = await api<V | null>('pay_view', { token_sha256: await linkTokenHash(token) });
  if (!v) {
    // not a rental: something a lister buys from Ajar (sponsored listings, store and lister plans)
    // or an order for an item bought from a lister (YP-36)
    const h = await linkTokenHash(token);
    // or one open amount of a rental: a monthly payment, extra days, a charge, a changed price
    const pv = (await api<PurchaseView | null>('owed_view', { token_sha256: h })) ?? (await api<PurchaseView | null>('purchase_view', { token_sha256: h })) ?? (await api<PurchaseView | null>('sale_view', { token_sha256: h }));
    if (!pv) {
      // or a cart: rentals from several listers paid together (YP-37)
      const cv = await api<CartView | null>('cart_view', { token_sha256: h });
      if (!cv) notFound();
      return <CartPay token={token} status={f.status} now={now} cv={cv} />;
    }
    return <PurchasePay token={token} status={f.status} now={now} pv={pv} />;
  }
  const { mode, provider } = payments();
  if (v.plan === 'deposit') {
    // a card for the deposit of a booked rental: nothing to sign and nothing to pay (REQ-112)
    const me = f.status === 'paid' ? await currentAccount() : null;
    const ready = me ? await api<Ready | null>('rental_ready', { account_id: me.id, id: v.request_id }).catch(() => null) : null;
    const back = <p><Link className="btn btn--primary" href={`/account/requests/${v.request_id}#deposit`}>Open my rental</Link></p>;
    return (
      <div className="wrap narrow" style={{ paddingTop: 24 }}>
        <h1>{f.status === 'paid' ? 'Your card is saved' : 'A card for the deposit'}</h1>
        <div className="card stack"><dl className="kv"><dt>Item</dt><dd><Link href={`/listing/${v.slug}`}>{v.title}</Link></dd><dt>Rental</dt><dd>{v.number}, {dayRange(v.start_date, v.end_date)}</dd>
          <dt>Deposit hold</dt><dd>{money(ready?.hold?.amount_cents ?? v.deposit_cents, v.currency)}. It is a hold, never a charge, unless a claim is approved.</dd><dt>Today</dt><dd data-testid="today">{money(0, v.currency)}</dd></dl></div>
        {f.status === 'paid' ? <div className={`note${ready?.hold?.refused ? ' bad' : ' ok'}`} role="status" data-testid="deposit-card-saved"><p>{ready?.hold ? holdWords(ready.hold, v.currency) : 'We place the deposit on this card.'}</p>{back}</div>
          : f.status !== 'open' ? <div className="note" role="status"><p>This link is no longer open. Start again from your rental.</p>{back}</div>
          : mode === 'fake' ? <div className="card"><Form action={payWithTestCard} submit="Save this card" busyText="Saving" testId="pay-form"><input type="hidden" name="token" value={token} />
            <label className="field"><span>Test card</span><select name="card" defaultValue="5555555555554444"><option value="5555555555554444">Mastercard, approved</option><option value="4242424242424242">Visa, approved</option></select><small>Test mode: no real card is used.</small></label></Form></div>
          : now.checking ? <p className="note" role="status">Your card is being checked. Reload the page in a minute.</p>
          : provider === 'airwallex' && now.intent?.clientSecret ? <div className="card"><AirwallexCard checkoutToken={now.intent.clientSecret} token={token} total="" setup label="Save this card" /></div>
          : <p className="note bad" role="alert">The card form could not be shown. Reload the page in a moment.</p>}
        {f.status === 'open' ? <p className="small muted">This becomes your card on file. The deposit is held on it, and monthly payments or approved charges of your rentals are taken from it too. Your card details go straight to our payment provider; we never see or store the number.</p> : null}
      </div>
    );
  }
  const brand = await brandName();
  const total = money(v.total_cents, v.currency);
  // what this link takes today: the whole rental, the first monthly payment, or nothing (cash at pickup, card saved)
  const today = money(v.today_cents, v.currency), setup = v.plan === 'pickup' || v.plan === 'invoice', billed = v.plan === 'invoice';
  // the rental terms come first: the card shows only once they are signed (rental_terms_required)
  const ready = f.status === 'open' ? await api<{ signed: boolean; document_id: string | null }>('pay_ready', { token_sha256: await linkTokenHash(token) }) : { signed: true, document_id: null };
  let terms: { blocks: Block[]; sha: string; signer: string } | null = null;
  if (!ready.signed) {
    const t = await api<{ fields: Record<string, string>; signer_name: string }>('terms_begin', { token_sha256: await linkTokenHash(token) }).catch(() => null);
    const ag = t ? await (await esign()).rpc<{ title: string; version: number; body: string } | null>('agreement_current', { p_kind: 'rental_terms' }) : null;
    if (t && ag) { const c = await prepareContent(ag, t.fields); terms = { blocks: c.blocks, sha: c.contentSha256, signer: t.signer_name }; }
  }
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <h1>{f.status === 'paid' ? 'You are booked' : 'Pay for your rental'}</h1>
      <div className="card stack">
        <dl className="kv">
          <dt>Item</dt><dd><Link href={`/listing/${v.slug}`}>{v.title}</Link></dd>
          <dt>{v.hours ? 'When' : 'Days'}</dt><dd>{v.hours && v.start_at ? `${when(v.start_at)}, ${plural(Number(v.hours), 'hour')}` : `${dayRange(v.start_date, v.end_date)} (${plural(v.billable_days ?? 1, 'day')})`}{v.units > 1 ? `, ${v.units} items` : ''}</dd>
          <dt>Rental</dt><dd>{money(v.subtotal_cents, v.currency)}</dd><dt>Service fee</dt><dd>{money(v.renter_fee_cents, v.currency)}</dd>{v.tax_cents ? <><dt>Tax</dt><dd>{money(v.tax_cents, v.currency)}</dd></> : null}
          <dt><strong>Total</strong></dt><dd><strong>{total}</strong></dd>
          {v.wallet_cents ? <><dt>Wallet credit</dt><dd>{money(v.wallet_cents, v.currency)} used first</dd></> : null}
          {v.plan === 'monthly' ? <><dt>Monthly</dt><dd>{plural(v.months ?? 1, 'payment')}: {today} today, then about {money(v.month_cents ?? 0, v.currency)} every 30 days from the start, on this card</dd></> : null}
          {setup ? <><dt>Paying</dt><dd>{billed ? `${total} on your company's next monthly invoice.` : `${total} in cash to the lister at pickup.`} Saving a card here charges nothing.</dd></> : <><dt>Today</dt><dd data-testid="today">{today}</dd></>}
          {v.deposit_cents ? <><dt>Deposit hold</dt><dd>{money(v.deposit_cents, v.currency)}, held on this card the morning of pickup and released after the return. It is a hold, never a charge, unless a damage claim is approved.</dd></> : null}
        </dl>
        {f.status === 'open' ? <Protection cents={v.deposit_cents} currency={v.currency} /> : null}
      </div>
      {f.status === 'paid' ? (
        <div className="note ok" role="status" data-testid="paid"><p><strong>{setup ? 'Card saved.' : `Paid: ${today}.`}</strong> Rental {v.number} is confirmed{billed ? `; ${total} goes on your company's invoice` : setup ? `; pay ${total} in cash at pickup` : ''}. A receipt is on its way by email, and the lister has been told.</p><p><Link className="btn btn--primary" href={`/account/requests/${v.request_id}`}>Open my rental</Link></p></div>
      ) : f.status !== 'open' ? (
        <div className="note" role="status"><p>{['confirmed', 'active', 'returned', 'closed'].includes(v.status) ? `Rental ${v.number} is already booked. Your rental page shows what was paid.` : 'This payment link has closed, because a newer one was opened, the price changed or it was too old. Nothing was charged. Start again from your rental.'}</p><p><Link className="btn btn--primary" href={`/account/requests/${v.request_id}`}>Open my rental</Link></p></div>
      ) : terms ? (
        <>
          <h2>Step 1 of 2: sign the rental terms</h2>
          <div className="card stack terms-doc" data-testid="terms">{terms.blocks.map((b, i) => b.t === 'title' ? <h3 key={i}>{b.text}</h3> : b.t === 'h' ? <h4 key={i}>{b.text}</h4> : b.t === 'li' ? <p key={i} className="small">&bull; {b.text}</p> : <p key={i} className="small" style={{ whiteSpace: 'pre-line' }}>{b.text}</p>)}</div>
          <div className="card"><Form action={signRentalTerms} submit="Sign and continue to payment" busyText="Signing" testId="sign-form"><input type="hidden" name="token" value={token} /><input type="hidden" name="content_sha256" value={terms.sha} />
            <label className="field"><span>Type your full name to sign</span><input type="text" name="signed_name" autoComplete="name" maxLength={120} required /><small>As it appears above: {terms.signer}.</small></label>
            <label className="check"><input type="checkbox" name="consent" required /> <span>{CONSENT_TEXT}</span></label></Form></div>
          <p className="small muted">You and the lister each get the signed copy by email. Nothing is charged until step 2.</p>
        </>
      ) : !ready.signed ? (
        <p className="note bad" role="alert">The rental terms could not be shown. Try again in a moment, or contact our team.</p>
      ) : (
        <>
          <p className="note ok small" data-testid="terms-signed">The rental terms are signed. The signed copy is on its way to you and the lister.</p>
          <h2>Terms</h2>
          <div className="card stack"><p className="small">By paying you agree to the <Link href="/terms">{brand === 'Ajar' ? 'Ajar terms' : 'rental terms'}</Link>: you return the item on time and in the condition you got it, and you are responsible for loss or damage while you have it.</p>
            {/* both sets of terms are always named, so the renter knows when the lister added none */}
            <p className="small"><strong>The lister's own terms</strong></p>{v.lister_terms ? <p className="small" style={{ whiteSpace: 'pre-line' }}>{v.lister_terms}</p> : <p className="small muted">The lister has added no terms of their own.</p>}</div>
          <h2>{ready.signed ? (setup ? 'Step 2 of 2: save a card' : provider === 'off' ? 'Step 2 of 2: pay by e-Transfer' : 'Step 2 of 2: pay by card') : 'Card'}</h2>
          {mode === 'fake' ? (
            <div className="card"><Form action={payWithTestCard} submit={setup ? 'Save card and book' : `Pay ${today}`} busyText="Paying" testId="pay-form"><input type="hidden" name="token" value={token} />
              <label className="field"><span>Test card</span><select name="card" defaultValue="4242424242424242"><option value="4242424242424242">Visa, approved</option><option value="4000000000000002">Declined</option><option value="4000000000009995">Not enough funds</option></select><small>Test mode: no real card is charged.</small></label></Form></div>
          ) : now.checking ? <p className="note" role="status">Your payment is being checked. Please do not pay again. We email you when it is done.</p>
          : provider === 'airwallex' && now.intent?.clientSecret ? (
            <div className="card"><AirwallexCard checkoutToken={now.intent.clientSecret} token={token} total={today} setup={setup} /></div>
          ) : v.sent ? <p className="note ok" role="status">You told us your e-Transfer is on its way. We email you when it arrives.</p>
          : provider === 'off' ? <ETransferPay token={token} reference={v.number} amountCents={v.today_cents} currency={v.currency} what="your rental" />
          : <p className="note bad" role="alert">The card form could not be shown. Reload the page in a moment.</p>}
          {provider === 'off' ? null : <p className="small muted">Your card details go straight to our payment provider. {brand === 'Ajar' ? 'Ajar never sees' : 'This site never sees'} or stores the card number.</p>}
        </>
      )}
    </div>
  );
}
