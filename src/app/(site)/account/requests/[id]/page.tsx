import { Fragment } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { api, said } from '@/lib/db/repo';
import { STATUS_WORDS, dayRange, endSentence, money, plural, when } from '@/lib/format';
import { requireAccount } from '@/server/account';
import { Form } from '@/features/forms/Form';
import { BlockMember } from '@/features/account/BlockMember';
import { RentalNext } from '@/features/rentals/RentalNext';
import { GoodToGo } from '@almash/kit/ready';
import { DepositPart } from '@/features/rentals/DepositPart';
import type { Ready } from '@/features/rentals/deposit';
import { idStep, isOver, nextStep } from '@/features/rentals/next';
import { Notice } from '@/features/site/parts';
import { MoneyFacts, PayChoice, rentalMoney } from '@/features/pay/RentalMoney';
import { rateRenter } from '@/server/actions/trust';
import { Owed } from '@/features/pay/OwedList';
import { stillToPay } from '@/server/owed';
import { todayToronto } from '@/features/games/rules';
import { answerOffer, answerRequest, askAgain, cancelRental, cancelRequest, markRental, offerRequest, replyRequest, reviewRental, withdrawOffer } from '@/server/actions/request';

// My request page: the renter and the lister each see their own view. Neither view carries the other's contact details.
import { brandedMeta } from '@/server/store';
import { requestShip } from '@/server/actions/shipping';
import { tipSet } from '@/server/actions/tips';
import { extensionAnswer, extensionAsk, rentalLater, rentalProblem } from '@/server/actions/trust';
import { PROBLEMS, PROBLEM_STEPS, extensionLead, extensionState, laterLead, problemLead, type RentalBack } from '@/features/rentals/problem';
import { ChangePart } from '@/features/rentals/ChangePart';
import type { ChangePrice, ChangeView } from '@/features/rentals/change';
import { RentalCheckin, type CheckinView } from '@/features/checkins/RentalCheckin';
export const generateMetadata = brandedMeta('Rent request');
export const dynamic = 'force-dynamic';
interface R { id: string; number: string; status: string; start_date: string; end_date: string; days: number; billable_days: number | null; units: number; hours: string | null; start_at: string | null; subtotal_cents: number; currency: string; title: string; slug: string;
  other_first: string; other_verified: boolean; pickup_area?: string; instant: boolean; renter_fee_cents?: number; tax_cents?: number; total_cents?: number; deposit_cents?: number; commission_cents?: number; commission_bps?: number; lister_earnings_cents?: number }
interface View { role: 'lister' | 'renter'; request: R; back?: RentalBack | null; offer: { id: string; start_date: string; end_date: string; subtotal_cents: number; note: string | null; expires_at: string } | null; review: { id: string; rating: number; body: string; reply: string | null } | null;
  messages: Array<{ from: string; body: string; at: string }>; answers?: Array<{ label: string; value: string }>; addons?: Array<{ id: string; name: string; qty: number; cents: number }>; addons_cents?: number; discount?: { code: string; cents: number } | null;
  tip?: { on: boolean; percents: number[]; checkout_cents: number; percent: number | null; after: Array<{ number: string; cents: number; paid_at: string }>; can_add: boolean };
  handoff?: { method: 'pickup' | 'delivery' | 'shipping'; address: string | null; postal: string | null; km: number | null; cents: number; lead_days: number | null; tracking: string | null; shipped_at: string | null } | null;
  /** the exact address, for the renter of a booked rental only (the database decides) */
  pickup?: { address: string | null; postal: string | null } | null;
  terms: { signed_at: string | null; document_id: string | null; cancelled_by: string | null; cancel_reason: string | null; cancelled_at: string | null; booked_by_team: boolean } | null;
  cancel: { paid_cents: number; refund_cents: number; full: boolean; hours: number; percent: number } | null; refunds: Array<{ amount_cents: number; status: string; at: string }> }
const WHO: Record<string, string> = { renter: 'the renter', lister: 'the lister', staff: 'the support team' };
interface RS { listing_review: { status: string; mine: boolean } | null; renter_review: { status: string; rating: number | null; body: string | null } | null; renter_rating: { count: number; average: number | null } | null; blind_days: number }
const TALK = ['new', 'needs_info', 'offered', 'accepted', 'confirmed', 'active', 'returned'];
// Extensions: the renter asks to keep the item longer, the lister answers, the card on file is charged
interface Ext { role: 'lister' | 'renter'; on: boolean; end_date: string; back_by: string; at_once: boolean; can_ask: boolean; late?: Array<{ end: string; days: number; total_cents: number; currency: string }> | null; extensions: Array<{ id: string; number: string; old_end: string; new_end: string; days: number; total_cents: number; lister_earnings_cents: number; currency: string; status: string; error: string | null; pay_by: string | null; to_pay: boolean; can_withdraw: boolean }> }
/** Other days or another price: the first offer, or the next version of the one that is out. */
function OfferForm({ r, price, note, submit }: { r: R; price?: number; note?: string | null; submit: string }) {
  return (
    <Form action={offerRequest} submit={submit} testId="offer-form"><input type="hidden" name="id" value={r.id} />
      <div className="grid2"><label className="field"><span>First day</span><input type="date" name="start" defaultValue={r.start_date} /></label><label className="field"><span>Last day</span><input type="date" name="end" defaultValue={r.end_date} /></label></div>
      <label className="field"><span>Price for the whole rental (CAD, optional)</span><input type="number" name="price" min="1" step="0.50" inputMode="decimal" />{price ? <small>Now {money(price, r.currency)}. Empty keeps the price a day.</small> : null}</label>
      <label className="field"><span>Note to the renter (optional)</span><textarea name="note" maxLength={2000} defaultValue={note ?? ''} /></label></Form>
  );
}
export default async function RequestPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ sent?: string; check?: string; paid?: string; cs?: string; ce?: string; cp?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const a = await requireAccount(`/account/requests/${id}`);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const ask = { start: String(sp.cs ?? '').slice(0, 10), end: String(sp.ce ?? '').slice(0, 10), price: String(sp.cp ?? '').slice(0, 12) };
  let askPrice: ChangePrice | null = null, askProblem = '';
  if (ask.start || ask.end || ask.price) try { askPrice = await api<ChangePrice>('change_price', { account_id: a.id, id, ...ask }); } catch (e) { askProblem = said(e); }
  const [v, rs, money_, ext, ci, owed, ready, change] = await Promise.all([api<View | null>('request_view', { account_id: a.id, id }), api<RS | null>('review_state', { account_id: a.id, id }), rentalMoney(a.id, id), api<Ext | null>('extension_view', { account_id: a.id, id }).catch(() => null), api<CheckinView | null>('checkin_view', { account_id: a.id, id }).catch(() => null), stillToPay(a.id, id),
    api<Ready | null>('rental_ready', { account_id: a.id, id }).catch(() => null), api<ChangeView | null>('change_view', { account_id: a.id, id }).catch(() => null)]);
  if (!v) notFound();
  const r = v.request, open = r.status === 'new' || r.status === 'needs_info';
  // an offer past its time and an accepted rental whose days are over have ended, also before the next clean-up marks them
  const past = isOver(r.status, v.offer?.expires_at, r.end_date, todayToronto());
  const ended = v.role === 'renter' && (past || ['expired', 'declined', 'cancelled'].includes(r.status)), sameDays = r.start_date >= todayToronto() && r.status !== 'accepted';
  const next = nextStep(v.role, r.status, { other: r.other_first, ends: v.back?.back_by ?? `the end of ${dayRange(r.end_date, r.end_date)}`, total: money(r.total_cents ?? r.subtotal_cents, r.currency), reviewed: v.role === 'renter' ? !!v.review || rs?.listing_review?.status === 'waiting' : !!rs?.renter_review,
    id: idStep(money_?.id), deposit: ready?.hold?.state === 'needed', owed: owed.some((o) => !o.how), sent: owed.some((o) => o.how), past });
  return (
    <div className="wrap narrow acct-page">
      <h1>{r.title}</h1>
      <p className="row rq-head"><span className="badge">{STATUS_WORDS[r.status] ?? r.status}</span><span className="small muted">{r.number}</span></p>
      {sp.sent && r.status === 'new' ? <Notice kind="ok">Sent. The lister has been asked, and you will get an email with the answer.</Notice> : null}
      {sp.paid && !owed.length ? <Notice kind="ok">Nothing is left to pay here. What was paid is listed below.</Notice> : null}
      <RentalNext status={r.status} next={next} />
      <Owed rows={owed} />
      {ended ? <div className="card stack" id="again" data-testid="again" style={{ margin: '16px 0' }}>
        {sameDays ? <Form action={askAgain} submit={`Ask again for ${r.hours && r.start_at ? when(r.start_at) : dayRange(r.start_date, r.end_date)}`} variant="amber" className="" busyText="Asking"><input type="hidden" name="id" value={r.id} /></Form> : null}
        <p className="small">{sameDays ? 'It sends the same request at today\'s price. ' : ''}<Link href={`/listing/${r.slug}`}>Choose new days</Link> or <Link href="/rent">find another item</Link>.</p></div> : null}
      {/* Good to go before the pickup: each side reads its own list, the lister never which detail of the renter is open */}
      {r.status === 'confirmed' && ready ? <div style={{ marginBottom: 16 }} data-testid="ready"><GoodToGo lines={ready.lines} what="the pickup" /></div> : null}
      <div className="card stack">
        <dl className="kv">
          <dt>Item</dt><dd><Link href={`/listing/${r.slug}`}>{r.title}</Link></dd>
          <dt>{v.role === 'lister' ? 'Renter' : 'Lister'}</dt><dd>{r.other_first}{r.other_verified ? ' (email confirmed)' : ''}</dd>
          <dt>{r.hours ? 'When' : 'Days'}</dt><dd>{r.hours && r.start_at ? `${when(r.start_at)}, ${plural(Number(r.hours), 'hour')}` : `${dayRange(r.start_date, r.end_date)} (${plural(r.billable_days ?? r.days, 'day')})`}{r.units > 1 ? `, ${r.units} items` : ''}</dd>{v.back && ['accepted', 'confirmed', 'active'].includes(r.status) ? <><dt>Back by</dt><dd data-testid="back-by">{v.back.back_by.replace(/^the /, 'The ')}{v.back.agreed ? ' (agreed later, free of charge)' : ''}</dd></> : null}
          <dt>Rental</dt><dd>{money(r.subtotal_cents, r.currency)}</dd>
          {v.role === 'renter' ? <><dt>Service fee</dt><dd>{money(r.renter_fee_cents ?? 0, r.currency)}</dd>{r.tax_cents ? <><dt>Tax</dt><dd>{money(r.tax_cents, r.currency)}</dd></> : null}
            <dt><strong>Total</strong></dt><dd><strong>{money(r.total_cents ?? r.subtotal_cents, r.currency)}</strong></dd>{r.deposit_cents ? <><dt>Deposit hold (returned)</dt><dd>{money(r.deposit_cents, r.currency)}</dd></> : null}</>
            : <><dt>Ajar commission ({((r.commission_bps ?? 0) / 100).toFixed(r.commission_bps && r.commission_bps % 100 ? 1 : 0)}%)</dt><dd>{money(r.commission_cents ?? 0, r.currency)}</dd><dt><strong>You keep</strong></dt><dd><strong>{money(r.lister_earnings_cents ?? r.subtotal_cents, r.currency)}</strong></dd></>}
          {v.pickup?.address ? <><dt>Pickup address</dt><dd>{v.pickup.address}{v.pickup.postal ? `, ${v.pickup.postal}` : ''}</dd></> : r.pickup_area ? <><dt>Pickup area</dt><dd>{r.pickup_area}</dd></> : null}
        </dl>
        {r.status === 'accepted' && v.role === 'renter' && !past ? <div className="note" id="pay" data-testid="pay-now"><p><strong>{v.terms?.booked_by_team ? 'Our support team set this up for you.' : r.instant ? 'Booked.' : 'The lister said yes.'}</strong></p>{money_ ? <PayChoice id={r.id} m={money_} /> : null}</div> : null}
        {v.terms?.signed_at ? <p className="small" data-testid="signed-terms">Rental terms signed {endSentence(when(v.terms.signed_at))} {v.terms.document_id ? <a href={`/account/documents/${v.terms.document_id}`}>Download the signed copy</a> : 'The signed copy is being made and will be here in a minute.'}</p> : null}
        {r.status === 'cancelled' && v.terms?.cancelled_by ? <p className="note">Cancelled by {endSentence(`${WHO[v.terms.cancelled_by] ?? v.terms.cancelled_by}${v.terms.cancelled_at ? ` ${when(v.terms.cancelled_at)}` : ''}`)}{v.terms.cancel_reason ? ` "${v.terms.cancel_reason}"` : ''}</p> : null}
        {v.refunds?.length ? <p className="small">{v.refunds.map((x, i) => <span key={i}>Refund of {money(x.amount_cents, r.currency)}: {x.status === 'done' ? 'sent to your card' : x.status === 'failed' ? 'our team is looking into it' : x.status === 'waiting' ? 'our team checks it first' : x.status === 'declined' ? 'not approved. Send our team a message if you do not agree' : 'on its way'}. </span>)}</p> : null}
        {money_ ? <MoneyFacts id={r.id} m={money_} /> : null}
        {r.status === 'confirmed' ? <p className="small"><a href={`/account/requests/${r.id}/calendar.ics`} download>Add it to my calendar</a></p> : null}
        {v.offer && r.status === 'offered' && !(past && v.role === 'renter') ? (
          <div className="note" id="offer" data-testid="offer">
            <p><strong>{v.role === 'renter' ? 'The lister made you an offer' : 'Your offer is with the renter'}</strong>: {dayRange(v.offer.start_date, v.offer.end_date)} for {money(v.offer.subtotal_cents, r.currency)}{v.role === 'renter' ? ` (total ${money(r.total_cents ?? 0, r.currency)} with the service fee and tax)` : ''}. It waits until {endSentence(when(v.offer.expires_at))}</p>
            {v.offer.note ? <p style={{ whiteSpace: 'pre-line' }}>{v.offer.note}</p> : null}
            {v.role === 'renter' ? <div className="row"><Form action={answerOffer} submit="Accept the offer" className="" testId="offer-accept"><input type="hidden" name="id" value={r.id} /><input type="hidden" name="offer_id" value={v.offer.id} /><input type="hidden" name="accept" value="true" /></Form>
              <Form action={answerOffer} submit="Decline" variant="ghost" className=""><input type="hidden" name="id" value={r.id} /><input type="hidden" name="accept" value="false" /></Form></div>
              : <details className="act"><summary className="btn btn--ghost ghost">Change the offer</summary><OfferForm r={r} price={v.offer.subtotal_cents} note={v.offer.note} submit="Send the new offer" />
                <Form action={withdrawOffer} submit="Take back the offer" variant="ghost" confirm="Take back this offer? The request closes and the renter is told." testId="offer-withdraw"><input type="hidden" name="id" value={r.id} />
                  <label className="field"><span>Why, for the renter (optional)</span><input type="text" name="note" maxLength={500} /></label></Form></details>}
          </div>
        ) : null}
        {sp.check ? <Notice kind="ok">{sp.check === 'findings' ? 'Check saved. Something was not fine at the return: you can open a claim within the return window.' : 'Check saved. The other side was emailed.'}</Notice> : null}
        {['confirmed', 'active', 'returned', 'closed'].includes(r.status) ? <p className="row" id="handover" data-testid="checks">
          {['confirmed', 'active'].includes(r.status) ? <Link className="btn btn--ghost btn--sm ghost sm" href={`/account/requests/${r.id}/check?stage=pickup`}>Pickup check</Link> : null}
          {['active', 'returned'].includes(r.status) ? <Link className="btn btn--ghost btn--sm ghost sm" href={`/account/requests/${r.id}/check?stage=return`}>Return check</Link> : null}
          <Link className="btn btn--ghost btn--sm ghost sm" href={`/account/requests/${r.id}/claim`}>Claims</Link>
          {v.role === 'lister' && rs?.renter_rating?.count ? <span className="small muted">Renter rated {rs.renter_rating.average} of 5 by {plural(rs.renter_rating.count, 'lister')}</span> : null}</p> : null}
        {v.role === 'lister' && r.status === 'confirmed' ? <Form action={markRental} submit="Mark as picked up" className="" testId="mark-picked-up"><input type="hidden" name="id" value={r.id} /><input type="hidden" name="what" value="picked_up" /></Form> : null}
        {v.role === 'lister' && r.status === 'active' ? <Form action={markRental} submit="Mark as returned" className="" testId="mark-returned"><input type="hidden" name="id" value={r.id} /><input type="hidden" name="what" value="returned" /></Form> : null}
      </div>
      {ready?.hold ? <DepositPart id={r.id} hold={ready.hold} currency={r.currency} /> : null}
      {v.role === 'lister' && open ? (
        <div className="card stack" id="answer" style={{ marginTop: 16 }}>
          <h2 style={{ marginTop: 0 }}>Your answer</h2>
          <Form action={answerRequest} submit="Accept" variant="amber" className="" testId="accept"><input type="hidden" name="id" value={r.id} /><input type="hidden" name="action" value="accept" /></Form>
          <div className="row acts">{!r.hours ? <details className="act"><summary className="btn btn--ghost ghost">Offer other days or another price</summary>
            <OfferForm r={r} submit="Send the offer" /></details> : null}
          <details className="act"><summary className="btn btn--ghost ghost">Ask a question first</summary><Form action={answerRequest} submit="Ask the renter"><input type="hidden" name="id" value={r.id} /><input type="hidden" name="action" value="needs_info" /><label className="field"><span>A question for the renter</span><textarea name="note" maxLength={2000} required /></label></Form></details></div>
          <Form action={answerRequest} submit="Decline" variant="danger" confirm="Decline this request?"><input type="hidden" name="id" value={r.id} /><input type="hidden" name="action" value="decline" /></Form>
        </div>
      ) : null}
      {r.status === 'closed' ? (
        <section className="card stack" id="review" style={{ marginTop: 16 }} aria-labelledby="rev-h" data-testid="review">
          <h2 id="rev-h" style={{ marginTop: 0 }}>Review</h2>
          {v.review ? <><p><strong>{v.review.rating} of 5</strong></p><p style={{ whiteSpace: 'pre-line' }}>{v.review.body}</p>
            {v.review.reply ? <p className="small"><strong>The lister replied:</strong> {v.review.reply}</p> : v.role === 'lister' ? <Form action={reviewRental} submit="Reply once, in public"><input type="hidden" name="reply_to" value={v.review.id} /><label className="field"><span>Your reply</span><textarea name="body" maxLength={1000} required /></label></Form> : null}</>
            : rs?.listing_review?.status === 'waiting' ? <p className="muted">{v.role === 'renter' ? 'Your review is sealed until the lister rates you too' : 'The renter left a review. It shows once you rate the renter'}, or after {rs.blind_days} days.</p>
            : v.role === 'renter' ? <Form action={reviewRental} submit="Send my review"><input type="hidden" name="id" value={r.id} />
              <label className="field"><span>Stars</span><select name="rating" required defaultValue=""><option value="">Choose</option>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} of 5</option>)}</select></label>
              <label className="field"><span>How was the item and the lister?</span><textarea name="body" maxLength={2000} /></label></Form> : <p className="muted">The renter has not reviewed this rental yet.</p>}
          {v.role === 'lister' ? (rs?.renter_review ? <p className="small">You rated the renter {rs.renter_review.rating} of 5{rs.renter_review.status === 'waiting' ? '. It shows to other listers once the renter has reviewed too.' : '.'}</p>
            : <Form action={rateRenter} submit="Rate the renter" testId="rate-renter"><input type="hidden" name="id" value={r.id} />
              <label className="field"><span>Stars for the renter</span><select name="rating" required defaultValue=""><option value="">Choose</option>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} of 5</option>)}</select></label>
              <label className="field"><span>How was the renter? Other listers read this.</span><textarea name="body" maxLength={2000} /></label></Form>) : null}
        </section>
      ) : null}
      {ci ? <RentalCheckin c={ci} href={`/account/requests/${id}#checkin`} /> : null}
      {ext && (ext.can_ask || ext.extensions.length) ? <section className="card stack" id="extend" data-testid="extend" aria-labelledby="ext-h"><h2 id="ext-h" style={{ marginTop: 0 }}>Keep it longer</h2>
        {ext.extensions.length ? <ul className="thread">{ext.extensions.map((x) => <li key={x.id}><small>{x.number} · {extensionState(x, when)}</small>
          <p>Until {dayRange(x.new_end, x.new_end)} ({plural(x.days, 'more day')}): {ext.role === 'renter' ? money(x.total_cents, x.currency) : `you keep ${money(x.lister_earnings_cents, x.currency)}`}{x.status === 'failed' && x.error ? `. ${x.error}` : ''}</p>
          {x.status === 'asked' && ext.role === 'lister' ? <div className="row"><Form action={extensionAnswer} submit="Agree" className="" testId="ext-accept"><input type="hidden" name="extension_id" value={x.id} /><input type="hidden" name="accept" value="true" /></Form>
            <Form action={extensionAnswer} submit="Decline" variant="ghost" className=""><input type="hidden" name="extension_id" value={x.id} /><input type="hidden" name="accept" value="false" /></Form></div> : null}
          {x.can_withdraw && ext.role === 'renter' ? <Form action={extensionAnswer} submit={x.status === 'asked' ? 'Withdraw my ask' : 'I no longer need these days'} variant="ghost sm" className=""><input type="hidden" name="extension_id" value={x.id} /><input type="hidden" name="accept" value="false" /></Form> : null}</li>)}</ul> : null}
        {ext.late?.length ? <div className="note stack" data-testid="late-offer"><p><strong>It was due back by {endSentence(ext.back_by)}</strong> Need it a little longer? Ask with one tap. {ext.at_once ? 'You pay on this page; nothing is charged by itself.' : 'Nothing is charged until the lister agrees.'}</p>
          <div className="row">{ext.late.map((o) => <Form key={o.end} action={extensionAsk} submit={`Until ${dayRange(o.end, o.end)}: ${money(o.total_cents, o.currency)}`} variant="sm" className="" busyText="Asking"><input type="hidden" name="id" value={r.id} /><input type="hidden" name="end" value={o.end} /></Form>)}</div></div> : null}
        {ext.can_ask ? <Form action={extensionAsk} submit="Ask to extend" busyText="Asking" testId="ext-form"><input type="hidden" name="id" value={r.id} />
          <label className="field"><span>New last day (now {dayRange(ext.end_date, ext.end_date)})</span><input type="date" name="end" min={ext.end_date} required /></label>
          <p className="small muted">{extensionLead(ext.at_once)}</p></Form> : null}
      </section> : null}
      {change && (change.can_ask || change.list.length) ? <ChangePart id={r.id} v={change} ask={ask} price={askPrice} problem={askProblem} closed={!!a.acting} /> : null}
      {v.back?.can_later ? <details className="card act" id="later" data-testid="later"><summary>Agree on a later return</summary>
        <Form action={rentalLater} submit="Save the later return" busyText="Saving" testId="later-form"><input type="hidden" name="id" value={r.id} />
          <p className="small muted">{laterLead(v.back)}</p>
          <div className="grid2"><label className="field"><span>Back on</span><input type="date" name="day" min={r.end_date} required /></label><label className="field"><span>Back by</span><input type="time" name="time" required /></label></div></Form></details> : null}
      {v.back?.can_report ? <details className="card act" id="problem" data-testid="problem"><summary>Something went wrong with the item</summary>
        <ol className="small">{PROBLEM_STEPS.map((x) => <li key={x}>{x}</li>)}</ol>
        <Form action={rentalProblem} submit="Send to our team" busyText="Sending" testId="problem-form"><input type="hidden" name="id" value={r.id} />
          <label className="field"><span>What happened</span><select name="kind" defaultValue="" required><option value="" disabled>Choose</option>{PROBLEMS.map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select></label>
          <label className="field"><span>In a few words</span><textarea name="text" maxLength={1500} /></label>
          <p className="small muted">{problemLead(v.back.team_only)}</p></Form></details> : null}
      {v.handoff && v.handoff.method !== 'pickup' ? <div className="card stack" data-testid="handoff-view"><h2 style={{ marginTop: 0 }}>{v.handoff.method === 'shipping' ? 'Shipping' : 'Delivery'}</h2>
        <dl className="kv"><dt>To</dt><dd>{v.handoff.address}{v.handoff.postal ? `, ${v.handoff.postal}` : ''}</dd>
          <dt>Fee</dt><dd>{money(v.handoff.cents, r.currency)}{v.handoff.km != null ? ` (${v.handoff.km} km)` : ''}</dd>
          {v.handoff.shipped_at ? <><dt>{v.handoff.method === 'shipping' ? 'Shipped' : 'Sent out'}</dt><dd>{when(v.handoff.shipped_at)}{v.handoff.tracking ? `, tracking ${v.handoff.tracking}` : ''}</dd></> : null}</dl>
        {v.role === 'lister' && !v.handoff.shipped_at && (r.status === 'confirmed' || r.status === 'active') ? <Form action={requestShip} submit={v.handoff.method === 'shipping' ? 'Mark as shipped' : 'Mark as out for delivery'} testId="mark-shipped"><input type="hidden" name="id" value={r.id} />
          <label className="field"><span>Tracking number{v.handoff.method === 'shipping' ? '' : ' (optional)'}</span><input name="tracking" maxLength={120} required={v.handoff.method === 'shipping'} /></label>
          <p className="small muted">{v.handoff.method === 'shipping' ? `Ship it so it arrives by the first day${v.handoff.lead_days ? ` (allow ${plural(v.handoff.lead_days, 'day')})` : ''}. We email the renter the tracking number.` : 'We tell the renter it is on its way.'}</p></Form> : null}
      </div> : null}
      {v.discount || v.tip?.checkout_cents || v.tip?.after.length || (v.role === 'renter' && v.tip?.can_add) ? <div className="card stack" id="tip" data-testid="tip-view"><h2 style={{ marginTop: 0 }}>Tip and discount</h2>
        <dl className="kv">{v.discount ? <><dt>Code {v.discount.code}</dt><dd>-{money(v.discount.cents, r.currency)} (paid by Ajar)</dd></> : null}
          {v.tip?.checkout_cents ? <><dt>Tip in the total{v.tip.percent ? ` (${v.tip.percent}%)` : ''}</dt><dd>{money(v.tip.checkout_cents, r.currency)}</dd></> : null}
          {v.tip?.after.map((t) => <Fragment key={t.number}><dt>Tip {t.number}</dt><dd>{money(t.cents, r.currency)}, {when(t.paid_at)}</dd></Fragment>)}</dl>
        {v.role === 'lister' && (v.tip?.checkout_cents || v.tip?.after.length) ? <p className="small muted">Tips are all yours: no commission, and they are paid out with your earnings.</p> : null}
        {v.role === 'renter' && v.tip?.on && v.tip.can_add ? <Form action={tipSet} submit={r.status === 'returned' || r.status === 'closed' ? 'Tip the lister' : 'Save the tip'} busyText="Saving" className="stack"><input type="hidden" name="id" value={r.id} />
          <div className="row" role="radiogroup" aria-label="Tip">{['none', ...v.tip.percents.map(String), 'custom'].map((c) => <label key={c} className="check"><input type="radio" name="tip_choice" value={c} defaultChecked={c === (v.tip?.percent ? String(v.tip.percent) : 'none')} /> <span>{c === 'none' ? 'No tip' : c === 'custom' ? 'Other amount' : `${c}%`}</span></label>)}</div>
          <label className="field"><span>Other amount (optional)</span><input name="tip_amount" inputMode="decimal" placeholder="10" /></label>
          <p className="small muted">All of it goes to the lister. {r.status === 'returned' || r.status === 'closed' ? 'You pay it by card on the next page.' : 'It is added to your total before you pay.'}</p></Form> : null}
      </div> : null}
      {v.addons?.length ? <div className="card" data-testid="addons-view"><h2 style={{ marginTop: 0 }}>Add-ons</h2><dl className="kv">{v.addons.map((x) => <div key={x.id} style={{ display: 'contents' }}><dt>{x.name}{x.qty > 1 ? ` x ${x.qty}` : ''}</dt><dd>{money(x.cents, r.currency)}</dd></div>)}</dl>
        <p className="small muted">Included in the rental price above{v.role === 'lister' ? ', with Ajar\'s commission on it as on the item' : ''}.</p></div> : null}
      {v.answers?.length ? <div className="card" data-testid="checkout-answers"><h2 style={{ marginTop: 0 }}>Answers at checkout</h2><dl className="kv">{v.answers.map((x, i) => <div key={i} style={{ display: 'contents' }}><dt>{x.label}</dt><dd>{x.value}</dd></div>)}</dl></div> : null}
      <h2 id="messages">Messages</h2>
      {v.messages.length ? <ul className="thread">{v.messages.map((m, i) => <li key={i} className={m.from === v.role ? 'me' : ''}><small>{m.from === v.role ? 'You' : m.from === 'staff' ? 'Support team' : m.from === 'lister' ? 'Lister' : 'Renter'} · {when(m.at)}</small>{m.body}</li>)}</ul> : <p className="muted">No messages yet.</p>}
      <p className="small muted">Phone numbers and emails are hidden in messages. That keeps both sides protected.</p>
      {TALK.includes(r.status) ? (
        <div className="card stack" style={{ marginTop: 16 }}>
          <Form action={replyRequest} submit="Send message" testId="message-form"><input type="hidden" name="id" value={r.id} /><label className="field"><span>Message to the {v.role === 'renter' ? 'lister' : 'renter'}</span><textarea name="body" maxLength={2000} required /></label></Form>
        </div>
      ) : null}
      {r.status === 'confirmed' && v.role === 'renter' && v.cancel ? (
        <details className="act" style={{ marginTop: 16 }} data-testid="cancel-rental"><summary className="btn danger">Cancel this rental</summary>
          <div className="card stack"><p>{v.cancel.full ? `You cancel ${v.cancel.hours} hours or more before the pickup day, so all of it comes back: ${money(v.cancel.refund_cents, r.currency)}.` : `The pickup is less than ${v.cancel.hours} hours away, so ${v.cancel.percent} percent of the rental price comes back, with any tip and delivery price: ${money(v.cancel.refund_cents, r.currency)}. The service fee is kept.`}</p>
            <Form action={cancelRental} submit="Cancel the rental" variant="danger" confirm="Cancel this rental? This cannot be undone."><input type="hidden" name="id" value={r.id} /></Form></div></details>
      ) : null}
      {r.status === 'confirmed' && v.role === 'lister' ? (
        <details className="act" style={{ marginTop: 16 }}><summary className="btn btn--ghost ghost">I cannot do this rental</summary>
          <div className="card stack"><p className="small">The renter gets everything back and you earn nothing for it. Our team may follow up to help the renter find another item.</p>
            <Form action={cancelRental} submit="Cancel the rental" variant="danger" confirm="Cancel this rental for the renter?"><input type="hidden" name="id" value={r.id} /><label className="field"><span>Why (the renter reads this)</span><textarea name="reason" maxLength={1000} required /></label></Form></div></details>
      ) : null}
      {v.role === 'renter' && (open || r.status === 'accepted' || r.status === 'offered') ? <div style={{ marginTop: 16 }}><Form action={cancelRequest} submit="Cancel my request" variant="danger" className="" confirm="Cancel this request?"><input type="hidden" name="id" value={r.id} /></Form></div> : null}
      <div style={{ marginTop: 16 }}><BlockMember who={v.role === 'renter' ? 'this lister' : 'this renter'} by={{ request_id: r.id }} /></div>
    </div>
  );
}
