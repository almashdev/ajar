import { render, type Block, type EmailDoc, type Rendered, type StoreBrand } from './layout.ts';
import { money, dayRange, plural } from '../lib/format.ts';

// Every email Ajar sends, by code (emails/catalogue.json lists them with who gets each and when). Codes are ported
// from the source platform's catalogue and renamed for a marketplace; lister_rent_request_new is new here.
type D = Record<string, unknown>;
const s = (d: D, k: string): string => String(d[k] ?? '');
const n = (d: D, k: string): number => Number(d[k] ?? 0);
const p = (text: string): Block => ({ kind: 'p', text });
const btn = (text: string, href: string): Block => ({ kind: 'button', text, href });
const small = (text: string): Block => ({ kind: 'small', text });
const requestFacts = (d: D): Block => ({ kind: 'facts', rows: [['Item', s(d, 'title')], ['Days', `${dayRange(s(d, 'start_date'), s(d, 'end_date'))}${d.days ? ` (${plural(n(d, 'days'), 'day')})` : ''}`],
  ...(d.subtotal_cents ? [['Rental', money(n(d, 'subtotal_cents'), s(d, 'currency') || 'CAD')] as [string, string]] : []), ['Request', s(d, 'number')]] });

/** What a lister earns on one rental: the rental price, Ajar's commission and what they keep (never the renter's fee). */
const listerMoney = (d: D): Block => { const c = s(d, 'currency') || 'CAD'; return { kind: 'facts', rows: [['Item', s(d, 'title')],
  ...(d.subtotal_cents ? [['Rental price', money(n(d, 'subtotal_cents'), c)], ['Ajar commission', money(n(d, 'commission_cents'), c)]] as Array<[string, string]> : []), ['You keep', money(n(d, 'lister_earnings_cents'), c)]] }; };

const AREA_WORDS: Record<string, string> = { listings: 'listings', rentals: 'rentals', payments: 'payments', users: 'members and leads', content: 'content', settings: 'settings' };
const LEVEL_WORDS: Record<string, string> = { none: 'no access', read: 'you can see it but not change it', write: 'you can see and change it', role: 'back to what your role allows' };
const CLAIM_WORDS: Record<string, string> = { damage: 'damage', missing: 'a missing part or item', late: 'a late return', cleaning: 'cleaning', other: 'a claim' };
const PLAN_NAMES: Record<string, string> = { store_domain: 'own-domain store plan', lister_plus: 'Plus plan', lister_pro: 'Pro plan' };
const planName = (d: D) => PLAN_NAMES[s(d, 'product')] ?? 'plan';
const planPage = (d: D) => (s(d, 'product') === 'store_domain' ? '/account/store' : '/account/plan');
const planWhat = (d: D) => (s(d, 'product') === 'store_domain' ? 'Your store can open on your own domain as soon as its DNS records are found.' : 'Your plan\'s listing limit, lower commission and featured days apply now.');

type Make = (d: D, o: string) => Omit<EmailDoc, 'category'> & { category?: EmailDoc['category'] };
export const TEMPLATES: Record<string, Make> = {
  account_created: (d, o) => ({ subject: 'Welcome to Ajar: confirm your email', preheader: 'One tap confirms your email address.', heading: `Welcome, ${s(d, 'first')}`,
    blocks: [p('Your Ajar account is ready. Confirm your email address so you can publish listings and send rent requests.'), btn('Confirm my email', `${o}/verify-email?token=${s(d, 'token')}`), small('The link works once and lasts 3 days. If you did not make this account, ignore this email.')] }),
  account_password_reset: (d, o) => ({ subject: 'Reset your Ajar password', preheader: 'Choose a new password.', heading: 'Choose a new password',
    blocks: [p(`Hi ${s(d, 'first')}, use the button to choose a new password.`), btn('Choose a new password', `${o}/update-password?token=${s(d, 'token')}`), small('The link works once and lasts 1 hour. If you did not ask for it, your password stays as it is.')] }),
  account_sign_in_link: (d, o) => ({ subject: 'Your Ajar sign-in link', preheader: 'One tap signs you in.', heading: 'Sign in to Ajar',
    blocks: [p(`Hi ${s(d, 'first')}, use the button to sign in.`), btn('Sign in', `${o}/api/auth/link?token=${s(d, 'token')}`), small('The link works once and lasts 20 minutes.')] }),
  lister_welcome: (d, o) => ({ subject: d.status === 'approved' ? 'You are a lister on Ajar' : 'We got your lister profile', preheader: 'What happens next.', heading: d.status === 'approved' ? 'You can list now' : 'Thanks, we are reviewing your profile',
    blocks: [p(d.status === 'approved' ? `Hi ${s(d, 'first')}, your lister profile is active. Add your first item: it takes a few minutes from a phone.` : `Hi ${s(d, 'first')}, our team reviews new lister profiles. You can add your items now; they go live as soon as the profile is approved.`), btn('List an item', `${o}/account/listings/new`)] }),
  lister_approved: (d, o) => ({ subject: 'Your Ajar lister profile is approved', preheader: 'Your listings can go live.', heading: 'You are approved',
    blocks: [p(`Hi ${s(d, 'first')}, your lister profile is approved.${n(d, 'published') > 0 ? ` ${plural(n(d, 'published'), 'listing')} went live just now.` : ''}`), btn('Open my listings', `${o}/account`)] }),
  listing_published: (d, o) => ({ subject: `Your listing is live: ${s(d, 'title')}`, preheader: 'Renters can find it now.', heading: 'Your listing is live',
    blocks: [p(`"${s(d, 'title')}" is on Ajar. Renters nearby can find it and send you rent requests. You answer each one from your account or from the email.`), btn('See my listing', `${o}/listing/${s(d, 'slug')}`)] }),
  listing_in_review: (d, o) => ({ subject: `We are reviewing your listing: ${s(d, 'title')}`, preheader: 'It goes live after a quick look.', heading: 'Your listing is in review',
    blocks: [p(s(d, 'reason_words') || 'Our team is taking a quick look before it goes live.'), btn('Open my listing', `${o}/account/listings/${s(d, 'id')}`)] }),
  listing_not_approved: (d, o) => ({ subject: `About your listing: ${s(d, 'title')}`, preheader: 'It needs a change before it can go live.', heading: 'Your listing needs a change',
    blocks: [p(`We could not publish "${s(d, 'title')}" as it is.`), { kind: 'quote', text: s(d, 'note') }, p('Start a new listing with that change and it can go live.'), btn('Open my account', `${o}/account`)] }),
  rent_request_received: (d, o) => ({ subject: `We sent your rent request: ${s(d, 'title')}`, preheader: 'The lister has been asked.', heading: 'Your request is with the lister',
    blocks: [p(`Hi ${s(d, 'renter_first')}, we asked the lister. You will get an email as soon as there is an answer. Nothing is charged for sending a request.`), requestFacts(d), btn('See my request', `${o}/account/requests/${s(d, 'id')}`)] }),
  lister_rent_request_new: (d, o) => ({ subject: `New rent request for ${s(d, 'title')}`, preheader: `${s(d, 'renter_first')} wants to rent your item.`, heading: `${s(d, 'renter_first')} wants to rent your item`,
    blocks: [requestFacts(d), ...(d.message ? [{ kind: 'quote', text: s(d, 'message') } as Block] : []), btn('Accept', `${o}/answer/${s(d, 'token')}?do=accept`), btn('Decline', `${o}/answer/${s(d, 'token')}?do=decline`),
      btn('Ask a question', `${o}/answer/${s(d, 'token')}?do=needs_info`), small('Each button opens a page where you confirm your answer. Contact details stay private: messages go through Ajar.')] }),
  lister_request_reply: (d, o) => ({ subject: `The renter replied about ${s(d, 'title')}`, preheader: 'Read the reply and answer.', heading: 'The renter replied',
    blocks: [{ kind: 'quote', text: s(d, 'message') }, btn('Open the request', `${o}/account/requests/${s(d, 'id')}`)] }),
  renter_request_needs_info: (d, o) => ({ subject: `A question about your request: ${s(d, 'title')}`, preheader: 'The lister asked a question.', heading: 'The lister has a question',
    blocks: [{ kind: 'quote', text: s(d, 'note') }, btn('Answer the question', `${o}/account/requests/${s(d, 'id')}`)] }),
  rent_request_accepted: (d, o) => ({ subject: `Accepted: ${s(d, 'title')}`, preheader: 'Sign and pay to book it.', heading: 'The lister said yes',
    blocks: [p(`Good news, ${s(d, 'renter_first')}. Sign the rental terms and pay on one page to book it. Nothing is booked until you pay.`), requestFacts(d), btn('Sign and pay', `${o}/account/requests/${s(d, 'id')}`)] }),
  rent_request_declined: (d, o) => ({ subject: `Your request for ${s(d, 'title')}`, preheader: 'The lister cannot do these days.', heading: 'The lister cannot do these days',
    blocks: [p(`Hi ${s(d, 'renter_first')}, the lister declined this request.`), ...(d.note ? [{ kind: 'quote', text: s(d, 'note') } as Block] : []), p('Other listers nearby may have the same item.'), btn('Find another one', `${o}/rent`)] }),
  rent_request_confirmed: (d, o) => ({ subject: `Confirmed: ${s(d, 'title')}`, preheader: 'Your rental is confirmed.', heading: 'Your rental is confirmed',
    blocks: [p(`Hi ${s(d, 'renter_first')}, your rental is confirmed. Use the messages on the rental to agree on the pickup time with the lister.`), requestFacts(d), btn('See my request', `${o}/account/requests/${s(d, 'id')}`)] }),
  game_code: (d, o) => ({ subject: `Your Ajar code: ${s(d, 'code')}`, preheader: s(d, 'label'), heading: 'Your prize is saved',
    blocks: [p(`Hi ${s(d, 'name')}, you won ${s(d, 'label')}.`), { kind: 'facts', rows: [['Code', s(d, 'code')], ['Good until', dayRange(s(d, 'expires_at').slice(0, 10), s(d, 'expires_at').slice(0, 10))]] }, p('Keep this email. The code applies when you pay for your first rental.'), btn('Find something to rent', `${o}/rent`)] }),
  staff_rent_request_new: (d, o) => ({ category: 'staff', subject: `New rent request ${s(d, 'number')}`, preheader: s(d, 'title'), heading: `Rent request ${s(d, 'number')}`,
    blocks: [requestFacts(d), p('The lister has been emailed. Step in if there is no answer.'), btn('Open the request', `${o}/staff/requests/${s(d, 'id')}`)] }),
  staff_request_waiting: (d, o) => ({ category: 'staff', subject: `Waiting for an answer: ${s(d, 'number')}`, preheader: 'The lister has not answered.', heading: `Request ${s(d, 'number')} is waiting`,
    blocks: [p(`The lister has not answered the request for "${s(d, 'title')}". Call the lister or answer for them.`), btn('Open the request', `${o}/staff/requests/${s(d, 'id')}`)] }),
  staff_request_accepted: (d, o) => ({ category: 'staff', subject: `Accepted, waiting for the renter to pay: ${s(d, 'number')}`, preheader: s(d, 'title'), heading: `Request ${s(d, 'number')} was accepted`,
    blocks: [requestFacts(d), p('The renter signs and pays from their account. If they paid another way, confirm it by hand on the request.'), btn('Open the request', `${o}/staff/requests/${s(d, 'id')}`)] }),
  staff_listing_ready_for_review: (d, o) => ({ category: 'staff', subject: `Listing to review: ${s(d, 'title')}`, preheader: s(d, 'reason'), heading: 'A listing is waiting for review',
    blocks: [{ kind: 'facts', rows: [['Listing', s(d, 'title')], ['Why', s(d, 'reason')]] }, btn('Open the review queue', `${o}/staff/listings`)] }),
  staff_lister_ready_for_review: (_d, o) => ({ category: 'staff', subject: 'A new lister profile to review', preheader: 'Approve or decline.', heading: 'A lister profile is waiting',
    blocks: [p('A new lister sent in their profile.'), btn('Open the lister queue', `${o}/staff/listers`)] }),
  staff_lead_new: (d, o) => ({ category: 'staff', subject: `New lead from the ${s(d, 'form')} form`, preheader: 'Take it or assign it.', heading: 'A new lead came in',
    blocks: [p('Open it to see the details and take it.'), btn('Open the lead', `${o}/staff/leads/${s(d, 'id')}`)] }),
  staff_site_health: (d, o) => ({ category: 'staff', subject: `Ajar site health: ${s(d, 'problem')}`, preheader: 'A check failed.', heading: 'A site check failed',
    blocks: [{ kind: 'facts', rows: [['Check', s(d, 'problem')], ['Since', s(d, 'since')]] }, btn('Open site health', `${o}/admin/health`)] }),
  lister_booking_new: (d, o) => ({ subject: `Booked: ${s(d, 'title')}`, preheader: 'Instant book accepted a rental for you.', heading: 'You have a new booking',
    blocks: [p(`Hi ${s(d, 'lister_first')}, a renter who has rented on Ajar before booked your item with instant book. It is confirmed as soon as they sign the rental terms and pay.`), requestFacts(d), btn('Open the rental', `${o}/account/requests/${s(d, 'id')}`)] }),
  lister_low_units: (d, o) => ({ subject: `Running low: ${s(d, 'title')}`, preheader: 'Few are left to rent.', heading: 'Your listing is running low',
    blocks: [p(`Hi ${s(d, 'first')}, ${n(d, 'free')} of your ${n(d, 'units')} are free on at least one of the coming days for "${s(d, 'title')}". Add more, or block days you cannot serve.`), btn('Open my calendar', `${o}/account/calendar`)] }),
  renter_request_message: (d, o) => ({ subject: `New message about ${s(d, 'title')}`, preheader: 'The lister wrote to you.', heading: 'You have a new message',
    blocks: [p(`Hi ${s(d, 'to_first')}, the lister wrote:`), { kind: 'quote', text: s(d, 'message') }, btn('Read and answer', `${o}/account/requests/${s(d, 'id')}`), small('Phone numbers and emails are hidden in messages. That keeps both sides protected.')] }),
  rent_offer_ready: (d, o) => ({ subject: `An offer for ${s(d, 'title')}`, preheader: 'The lister offered other days or another price.', heading: 'The lister made you an offer',
    blocks: [p(`Hi ${s(d, 'renter_first')}, the lister answered your request with an offer. It waits for you for a limited time.`), { kind: 'facts', rows: [['Item', s(d, 'title')], ['Days', dayRange(s(d, 'start_date'), s(d, 'end_date'))], ['Rental', money(n(d, 'subtotal_cents'), s(d, 'currency') || 'CAD')], ['Total with fee and tax', money(n(d, 'total_cents'), s(d, 'currency') || 'CAD')], ['Request', s(d, 'number')]] }, btn('See the offer', `${o}/account/requests/${s(d, 'id')}`)] }),
  rent_offer_accepted: (d, o) => ({ subject: `Offer accepted: ${s(d, 'title')}`, preheader: 'The renter said yes.', heading: 'Your offer was accepted',
    blocks: [p(`Hi ${s(d, 'lister_first')}, the renter accepted your offer for ${dayRange(s(d, 'start_date'), s(d, 'end_date'))}. The rental is confirmed as soon as they sign the rental terms and pay.`), btn('Open the rental', `${o}/account/requests/${s(d, 'id')}`)] }),
  rent_offer_declined: (d, o) => ({ subject: `Offer declined: ${s(d, 'title')}`, preheader: 'The renter said no this time.', heading: 'Your offer was declined',
    blocks: [p(`Hi ${s(d, 'lister_first')}, the renter declined your offer. The days are free again.`), btn('Open my account', `${o}/account`)] }),
  rent_offer_expired: (d, o) => ({ subject: `The offer for ${s(d, 'title')} has expired`, preheader: 'Send a new request any time.', heading: 'The offer expired',
    blocks: [p(`Hi ${s(d, 'first')}, the lister's offer on request ${s(d, 'number')} was not answered in time, so it closed. The item may still be free: send a new request.`), btn('See the listing', `${o}/listing/${s(d, 'slug')}`)] }),
  renter_review_request: (d, o) => ({ subject: `How was ${s(d, 'title')}?`, preheader: 'A short review helps the next renter.', heading: 'Review your rental',
    blocks: [p(`Hi ${s(d, 'first')}, your rental ${s(d, 'number')} is finished. Tell other renters how the item and the lister were. It takes a minute.`), btn('Write my review', `${o}/account/requests/${s(d, 'id')}`)] }),
  lister_review_received: (d, o) => ({ subject: `A new review of ${s(d, 'title')}`, preheader: 'A renter reviewed your item.', heading: 'You got a review',
    blocks: [p(`Hi ${s(d, 'lister_first')}, a renter reviewed "${s(d, 'title')}". Rate the renter and both reviews show together; otherwise they show after 14 days. Then you can reply once, in public.`), btn('Rate the renter', `${o}/account/requests/${s(d, 'request_id')}`)] }),
  lister_ad_topup_receipt: (d, o) => ({ subject: `Receipt: ad balance top-up ${s(d, 'number')}`, preheader: 'Your ad balance is topped up.', heading: 'Your ad balance is topped up',
    blocks: [p(`Hi ${s(d, 'first')}, thank you. Your card was charged and the money is in your ad balance. Promotions that stopped for lack of money show again.`), { kind: 'facts', rows: [['Receipt', s(d, 'number')], ['Paid', money(n(d, 'amount_cents'), s(d, 'currency') || 'CAD')], ['Ad balance now', money(n(d, 'balance_cents'), s(d, 'currency') || 'CAD')]] }, btn('Promote my listings', `${o}/account/promote`)] }),
  lister_featured_receipt: (d, o) => ({ subject: `Receipt: featured listing ${s(d, 'number')}`, preheader: 'Your listing is featured now.', heading: 'Your listing is featured',
    blocks: [p(`Hi ${s(d, 'first')}, your listing now comes first in its category with a Featured mark${d.ends_at ? ` until ${dayRange(s(d, 'ends_at').slice(0, 10), s(d, 'ends_at').slice(0, 10))}` : ''}. Renters see it marked Sponsored.`), { kind: 'facts', rows: [['What', s(d, 'title')], ['Receipt', s(d, 'number')], ['Paid', `${money(n(d, 'amount_cents'), s(d, 'currency') || 'CAD')}${d.paid_with === 'ad_balance' ? ' from your ad balance' : ' by card'}`]] }, btn('See my promotions', `${o}/account/promote`)] }),
  lister_feature_ended: (d, o) => ({ subject: `Featuring ended: ${s(d, 'title')}`, preheader: 'Your listing is back in the usual order.', heading: 'Your featured days are over',
    blocks: [p(`Hi ${s(d, 'first')}, "${s(d, 'title')}" is back in the usual order. Feature it again or promote it per click to keep it in front of renters.`), btn('Promote my listings', `${o}/account/promote`)] }),
  lister_promo_stopped: (d, o) => ({ subject: `Your promoted listing stopped: ${s(d, 'title')}`, preheader: d.reason === 'budget' ? 'The total budget is used up.' : 'Your ad balance ran out.', heading: 'Your promotion has stopped',
    blocks: [p(`Hi ${s(d, 'first')}, "${s(d, 'title')}" is no longer shown in the Sponsored places because ${d.reason === 'budget' ? 'its total budget is used up' : 'your ad balance cannot cover another click'}. Nothing more is charged.`), { kind: 'facts', rows: [['Spent on this promotion', money(n(d, 'spent_cents'), 'CAD')], ['Ad balance', money(n(d, 'balance_cents'), 'CAD')]] }, p(d.reason === 'budget' ? 'Raise the budget to start it again.' : 'Top up your balance and it starts again by itself.'), btn('Promote my listings', `${o}/account/promote`)] }),
  lister_plan_receipt: (d, o) => ({ subject: `Receipt: ${planName(d)} ${s(d, 'number')}`, preheader: 'Your plan is on.', heading: 'Your plan is on',
    blocks: [p(`Hi ${s(d, 'first')}, thank you. ${planWhat(d)} It renews each month from the same card until you cancel.`), { kind: 'facts', rows: [['Plan', planName(d)], ['Receipt', s(d, 'number')], ['Paid', money(n(d, 'amount_cents'), 'CAD')], ...(d.period_end ? [['Next renewal', dayRange(s(d, 'period_end').slice(0, 10), s(d, 'period_end').slice(0, 10))] as [string, string]] : [])] }, btn('Open my plan', `${o}${planPage(d)}`)] }),
  lister_plan_renewed: (d, o) => ({ subject: `Receipt: ${planName(d)} renewed`, preheader: 'Your plan renewed for another month.', heading: 'Your plan renewed',
    blocks: [p(`Hi ${s(d, 'first')}, your ${planName(d)} renewed for another month from your card on file.`), { kind: 'facts', rows: [['Receipt', s(d, 'number')], ['Paid', money(n(d, 'amount_cents'), 'CAD')], ...(d.period_end ? [['Next renewal', dayRange(s(d, 'period_end').slice(0, 10), s(d, 'period_end').slice(0, 10))] as [string, string]] : [])] }, btn('Open my plan', `${o}${planPage(d)}`)] }),
  lister_plan_payment_failed: (d, o) => ({ subject: `Your ${planName(d)} payment did not go through`, preheader: 'Update the card to keep your plan.', heading: 'The renewal did not go through',
    blocks: [p(`Hi ${s(d, 'first')}, we could not charge ${money(n(d, 'amount_cents'), 'CAD')} for your ${planName(d)}: ${s(d, 'error')} It keeps working for ${n(d, 'grace_days')} days. Pay now with a card that works to keep it.`), btn('Pay now', `${o}${planPage(d)}`)] }),
  lister_plan_ended: (d, o) => ({ subject: `Your ${planName(d)} has ended`, preheader: d.product === 'store_domain' ? 'Your store is back on its free address.' : 'You are on the free plan now.', heading: 'Your plan has ended',
    blocks: [p(`Hi ${s(d, 'first')}, your ${planName(d)} has ended${d.cancelled ? ', as you asked' : ' because the renewal could not be paid'}. ${d.product === 'store_domain' ? `Your store stays open at its free address${d.origin ? ` (${s(d, 'origin')})` : ''}.` : 'Your listings stay as they are; extras of the plan are paused.'} You can start it again any time.`), btn('Open my plan', `${o}${planPage(d)}`)] }),
  lister_store_domain_ready: (d, o) => ({ subject: `Your domain is connected: ${s(d, 'domain')}`, preheader: 'Your store works on your own domain.', heading: 'Your domain is connected',
    blocks: [p(`Hi ${s(d, 'first')}, we found your DNS records for ${s(d, 'domain')}. ${d.live ? 'Your store opens there now; the secure certificate is made on the first visit.' : 'Start the own-domain plan and your store opens there at once.'}`), btn('Open my store settings', `${o}/account/store`)] }),
  lister_rental_completed: (d, o) => ({ subject: `Finished: ${s(d, 'title')}`, preheader: 'The rental is closed.', heading: 'A rental is finished',
    blocks: [p(`Hi ${s(d, 'first')}, rental ${s(d, 'number')} is closed.`), listerMoney(d), btn('Open the rental', `${o}/account/requests/${s(d, 'id')}`)] }),
  rental_pickup_soon: (d, o) => ({ subject: `Pickup soon: ${s(d, 'title')}`, preheader: 'A reminder for both sides.', heading: 'The pickup is coming up',
    blocks: [p(`Hi ${s(d, 'first')}, ${d.role === 'lister' ? 'your renter picks up' : 'you pick up'} "${s(d, 'title')}" on ${dayRange(s(d, 'start_date'), s(d, 'start_date'))}. Use the messages on the rental to agree on the time.`), btn('Open the rental', `${o}/account/requests/${s(d, 'id')}`)] }),
  rental_return_due: (d, o) => ({ subject: `Return due: ${s(d, 'title')}`, preheader: 'A reminder for both sides.', heading: 'The return is coming up',
    blocks: [p(`Hi ${s(d, 'first')}, "${s(d, 'title')}" is due back on ${dayRange(s(d, 'end_date'), s(d, 'end_date'))}. ${d.role === 'lister' ? 'Mark it returned on the rental when you have it back.' : 'Return it clean and on time.'}`), btn('Open the rental', `${o}/account/requests/${s(d, 'id')}`)] }),
  renter_payment_receipt: (d, o) => ({ subject: `Receipt: ${s(d, 'title')}`, preheader: 'Your rental is paid and confirmed.', heading: 'You are booked',
    blocks: [p(`Hi ${s(d, 'first')}, thank you. Your payment went through and rental ${s(d, 'number')} is confirmed.`), { kind: 'facts', rows: [['Item', s(d, 'title')], ['Days', dayRange(s(d, 'start_date'), s(d, 'end_date'))], ['Rental', money(n(d, 'subtotal_cents'), s(d, 'currency') || 'CAD')], ['Service fee', money(n(d, 'renter_fee_cents'), s(d, 'currency') || 'CAD')],
      ['Tax', money(n(d, 'tax_cents'), s(d, 'currency') || 'CAD')], ['Paid', money(n(d, 'total_cents'), s(d, 'currency') || 'CAD')]] }, ...(n(d, 'deposit_cents') ? [small(`A deposit hold of ${money(n(d, 'deposit_cents'), s(d, 'currency') || 'CAD')} is placed on your card the morning of pickup and released after the return.`)] : []), btn('Open my rental', `${o}/account/requests/${s(d, 'id')}`)] }),
  lister_booking_confirmed: (d, o) => ({ subject: `Paid and confirmed: ${s(d, 'title')}`, preheader: 'The renter paid.', heading: 'A rental is confirmed',
    blocks: [p(`Hi ${s(d, 'first')}, the renter paid and rental ${s(d, 'number')} is confirmed for ${dayRange(s(d, 'start_date'), s(d, 'end_date'))}. Use the messages on the rental to agree on the pickup time.`), listerMoney(d), btn('Open the rental', `${o}/account/requests/${s(d, 'id')}`)] }),
  renter_deposit_declined: (d, o) => ({ subject: `Your deposit hold did not go through: ${s(d, 'title')}`, preheader: 'Update the card before pickup.', heading: 'The deposit hold did not go through',
    blocks: [p(`Hi ${s(d, 'first')}, we tried to place the deposit hold of ${money(n(d, 'deposit_cents'), s(d, 'currency') || 'CAD')} for rental ${s(d, 'number')} and your bank said no. Check that the card has room for it, or add another card on your rental page before the pickup. Our support team can help if it keeps failing.`), btn('Open my rental', `${o}/account/requests/${s(d, 'id')}`)] }),
  renter_deposit_released: (d, o) => ({ subject: `Your deposit hold is released: ${s(d, 'title')}`, preheader: 'Nothing was charged.', heading: 'Your deposit hold is released',
    blocks: [p(`Hi ${s(d, 'first')}, the deposit hold of ${money(n(d, 'deposit_cents'), s(d, 'currency') || 'CAD')} for rental ${s(d, 'number')} was released. Nothing was charged. Your bank may take a few days to show it.`), btn('Open my rental', `${o}/account/requests/${s(d, 'id')}`)] }),
  lister_payout_sent: (d, o) => ({ subject: `Payout sent: ${money(n(d, 'amount_cents'), s(d, 'currency') || 'CAD')}`, preheader: 'Money is on its way to your bank.', heading: 'Your payout is on its way',
    blocks: [p(`Hi ${s(d, 'first')}, we sent ${money(n(d, 'amount_cents'), s(d, 'currency') || 'CAD')} for rental ${s(d, 'number')} to your payout account. It reaches your bank in a few business days.`), btn('See my payouts', `${o}/account/payouts`)] }),
  account_deletion_received: (d, o) => ({ subject: 'We got your request to delete your Ajar account', preheader: 'Done within 30 days.', heading: 'Your deletion request',
    blocks: [p(`Hi ${s(d, 'first')}, we got your request to delete your Ajar account. We delete your profile, listings, messages and personal details within 30 days and email you when it is done. Open rentals finish first.`), p('Changed your mind? Open your profile and choose Keep my account.'), btn('Open my profile', `${o}/account/profile`)] }),
  staff_site_recovered: (d, o) => ({ category: 'staff', subject: `Ajar site health: recovered`, preheader: 'A check passes again.', heading: 'A site check passes again',
    blocks: [{ kind: 'facts', rows: [['Was', s(d, 'problem')], ['Since', s(d, 'since')]] }, btn('Open site health', `${o}/admin/health`)] }),
  // R2, the rest: signed terms, Book it now, cancellations, refunds, failed cards, disputes and the staff digest
  renter_agreement_signed: (d, o) => ({ subject: `Signed rental terms: ${s(d, 'title')}`, preheader: 'Your signed copy is ready.', heading: 'The rental terms are signed',
    blocks: [p(`The rental terms for rental ${s(d, 'number')} are signed. The signed copy, with its certificate, is on the rental page for both the renter and the lister.`), btn('Open the rental', `${o}/account/requests/${s(d, 'id')}`), small('Keep it with your records. It holds Ajar\'s terms and the lister\'s own terms as they were when the renter signed.')] }),
  renter_booked_by_team: (d, o) => ({ subject: `We set up your rental: ${s(d, 'title')}`, preheader: 'Sign and pay to book it.', heading: 'Your rental is ready to book',
    blocks: [p(`Hi ${s(d, 'renter_first')}, as you asked, the Ajar team set up this rental for you. Sign the rental terms and pay on one page to book it. Nothing is booked until you pay.`), requestFacts(d),
      { kind: 'facts', rows: [['Total with fee and tax', money(n(d, 'total_cents'), s(d, 'currency') || 'CAD')]] }, btn('Sign and pay', `${o}/account/requests/${s(d, 'id')}`)] }),
  lister_booked_by_team: (d, o) => ({ subject: `A renter is booking ${s(d, 'title')}`, preheader: 'The Ajar team set up a rental for you.', heading: 'A rental is on its way',
    blocks: [p(`Hi ${s(d, 'lister_first')}, a renter asked the Ajar team to book your item, so we set up the rental for them. It is confirmed as soon as they sign the rental terms and pay.`), requestFacts(d), btn('Open the rental', `${o}/account/requests/${s(d, 'id')}`)] }),
  renter_booking_cancelled: (d, o) => ({ subject: `Cancelled: ${s(d, 'title')}`, preheader: 'Your cancellation is done.', heading: 'Your rental is cancelled',
    blocks: [p(`Hi ${s(d, 'renter_first')}, rental ${s(d, 'number')} is cancelled as you asked.`), { kind: 'facts', rows: [['Item', s(d, 'title')], ['Days', dayRange(s(d, 'start_date'), s(d, 'end_date'))], ['Back to your card', money(n(d, 'refund_cents'), s(d, 'currency') || 'CAD')]] },
      p(n(d, 'refund_cents') > 0 ? 'The refund reaches your card in 5 to 10 business days.' : 'This cancellation came too close to pickup for a refund.'), btn('Find something else', `${o}/rent`)] }),
  renter_booking_cancelled_by_us: (d, o) => ({ subject: `Your rental was cancelled: ${s(d, 'title')}`, preheader: 'Everything you paid comes back to you.', heading: 'We are sorry, your rental was cancelled',
    blocks: [p(`Hi ${s(d, 'renter_first')}, rental ${s(d, 'number')} was cancelled by the ${d.by === 'lister' ? 'lister' : 'Ajar team'}.`), ...(d.reason ? [{ kind: 'quote', text: s(d, 'reason') } as Block] : []),
      { kind: 'facts', rows: [['Item', s(d, 'title')], ['Days', dayRange(s(d, 'start_date'), s(d, 'end_date'))], ['Back to your card', money(n(d, 'refund_cents'), s(d, 'currency') || 'CAD')]] },
      p(d.refund_waiting ? 'The refund is being approved and then reaches your card in 5 to 10 business days.' : 'The refund reaches your card in 5 to 10 business days.'), p('Our team can help you find the same item from another lister nearby.'), btn('Find another one', `${o}/rent`)] }),
  lister_booking_cancelled: (d, o) => ({ subject: `Rental cancelled: ${s(d, 'title')}`, preheader: d.by === 'lister' ? 'Your cancellation is done.' : 'The days are free again.', heading: 'A rental was cancelled',
    blocks: [p(`Hi ${s(d, 'lister_first')}, rental ${s(d, 'number')} for ${dayRange(s(d, 'start_date'), s(d, 'end_date'))} was cancelled by ${d.by === 'lister' ? 'you' : d.by === 'renter' ? 'the renter' : 'the Ajar team'}. The days are free again on your calendar.`),
      ...(d.by !== 'lister' && d.reason ? [{ kind: 'quote', text: s(d, 'reason') } as Block] : []),
      ...(n(d, 'lister_earnings_cents') > 0 ? [{ kind: 'facts', rows: [['You still keep', money(n(d, 'lister_earnings_cents'), s(d, 'currency') || 'CAD')]] } as Block, p('It is in your balance now and can be withdrawn.')] : []),
      btn('Open my calendar', `${o}/account/calendar`)] }),
  staff_cancellation_received: (d, o) => ({ category: 'staff', subject: `Cancelled by the ${d.by === 'staff' ? 'team' : s(d, 'by')}: ${s(d, 'number')}`, preheader: s(d, 'title'), heading: `Rental ${s(d, 'number')} was cancelled`,
    blocks: [{ kind: 'facts', rows: [['Item', s(d, 'title')], ['Days', dayRange(s(d, 'start_date'), s(d, 'end_date'))], ['Cancelled by', d.by === 'staff' ? 'the team' : s(d, 'by')], ['Refund', money(n(d, 'refund_cents'), s(d, 'currency') || 'CAD')]] },
      ...(d.reason ? [{ kind: 'quote', text: s(d, 'reason') } as Block] : []), p(d.by === 'lister' ? 'Help the renter find the same item from another lister.' : 'Check the refund went out.'), btn('Open the rental', `${o}/staff/requests/${s(d, 'id')}`)] }),
  staff_refund_approval: (d, o) => ({ category: 'staff', subject: `A refund waits for your approval: ${s(d, 'number')}`, preheader: money(n(d, 'amount_cents')), heading: 'Approve or decline a refund',
    blocks: [{ kind: 'facts', rows: [['Rental', s(d, 'number')], ['Amount', money(n(d, 'amount_cents'))], ['Why', s(d, 'reason')]] }, p('It is above the Finance limit, so an Admin other than the person who asked decides.'), btn('Open approvals', `${o}/staff/approvals`)] }),
  renter_refund_issued: (d, o) => ({ subject: `Refund sent: ${money(n(d, 'amount_cents'), s(d, 'currency') || 'CAD')}`, preheader: 'It is on its way to your card.', heading: 'Your refund is on its way',
    blocks: [p(`Hi ${s(d, 'first')}, we refunded ${money(n(d, 'amount_cents'), s(d, 'currency') || 'CAD')} for rental ${s(d, 'number')} (${s(d, 'title')}) to the card you paid with. It shows in 5 to 10 business days.`), btn('Open the rental', `${o}/account/requests/${s(d, 'id')}`)] }),
  renter_balance_overdue: (d, o) => ({ subject: `Still yours if you want it: ${s(d, 'title')}`, preheader: 'Sign and pay to book it.', heading: 'Your rental is not booked yet',
    blocks: [p(`Hi ${s(d, 'first')}, the lister said yes to rental ${s(d, 'number')}, but it is not paid yet, so the days are not held for you. Sign and pay to book it before someone else does.`),
      { kind: 'facts', rows: [['Item', s(d, 'title')], ['Days', dayRange(s(d, 'start_date'), s(d, 'end_date'))], ['Total', money(n(d, 'total_cents'), s(d, 'currency') || 'CAD')]] }, btn('Sign and pay', `${o}/account/requests/${s(d, 'id')}`), small('Changed your mind? Cancel the request from the same page.')] }),
  renter_payment_failed: (d, o) => ({ subject: `Your payment did not go through: ${s(d, 'title')}`, preheader: 'Nothing was charged. Try again.', heading: 'Your card was declined',
    blocks: [p(`Hi ${s(d, 'first')}, your bank declined the payment of ${money(n(d, 'total_cents'), s(d, 'currency') || 'CAD')} for rental ${s(d, 'number')}. Nothing was charged. Try again with the same card or another one.`), btn('Try again', `${o}/account/requests/${s(d, 'id')}`)] }),
  staff_payment_failed: (d, o) => ({ category: 'staff', subject: `A card was declined: ${s(d, 'number')}`, preheader: s(d, 'title'), heading: `A payment failed on ${s(d, 'number')}`,
    blocks: [{ kind: 'facts', rows: [['Item', s(d, 'title')], ['Amount', money(n(d, 'total_cents'), s(d, 'currency') || 'CAD')], ['Bank said', s(d, 'error')]] }, p('The renter was emailed to try again. Call them if the pickup is close.'), btn('Open the rental', `${o}/staff/requests/${s(d, 'id')}`)] }),
  staff_dispute_opened: (d, o) => ({ category: 'staff', subject: `A card dispute was opened: ${s(d, 'number')}`, preheader: 'Answer it before the due date.', heading: 'A renter disputed a payment',
    blocks: [{ kind: 'facts', rows: [['Rental', s(d, 'number')], ['Amount', money(n(d, 'amount_cents'))], ['Reason', s(d, 'reason')], ['Answer by', s(d, 'evidence_due_at') ? dayRange(s(d, 'evidence_due_at').slice(0, 10), s(d, 'evidence_due_at').slice(0, 10)) : 'See the payment provider']] },
      p('The lister\'s payout for this rental is on hold until the dispute ends. Gather the signed rental terms, the messages and any photos.'), btn(d.id ? 'Open the rental' : 'Open money', d.id ? `${o}/staff/requests/${s(d, 'id')}` : `${o}/staff/money`)] }),
  staff_digest: (d, o) => ({ category: 'staff', subject: 'Your Ajar morning summary', preheader: `${plural(n(d, 'todos'), 'to do')} open.`, heading: `Good morning, ${s(d, 'first')}`,
    blocks: [{ kind: 'facts', rows: [['Your to dos', String(n(d, 'todos'))], ['Requests waiting for an answer', String(n(d, 'requests_waiting'))], ['Accepted, not paid', String(n(d, 'unpaid'))], ['Pickups today', String(n(d, 'pickups_today'))], ['Returns today', String(n(d, 'returns_today'))],
      ['Listings to review', String(n(d, 'listings_review'))], ['Lister profiles to review', String(n(d, 'listers_pending'))], ['Refunds waiting for approval', String(n(d, 'refunds_waiting'))], ['Deposit holds that failed', String(n(d, 'deposits_failed'))],
      ['Payouts held or failed', String(n(d, 'payouts_stuck'))], ['Open card disputes', String(n(d, 'disputes_open'))], ['New leads', String(n(d, 'leads_new'))]] }, btn('Open today', `${o}/staff`)] }),
  // R3: team access, privacy requests and saved listings (YP-18, YP-19, YP-22)
  staff_access_changed: (d, o) => ({ category: 'staff', subject: `Your Ajar access changed: ${AREA_WORDS[s(d, 'area')] ?? s(d, 'area')}`, preheader: LEVEL_WORDS[s(d, 'level')] ?? '', heading: 'Your access changed',
    blocks: [p(`Hi ${s(d, 'first')}, an Admin changed what you can do in ${AREA_WORDS[s(d, 'area')] ?? s(d, 'area')}: ${LEVEL_WORDS[s(d, 'level')] ?? ''}. The portal menu follows it from your next page.`), btn('Open the portal', `${o}/staff`)] }),
  account_privacy_received: (d, o) => ({ subject: d.kind === 'export' ? 'We are preparing a copy of your Ajar data' : 'We got your request to delete your Ajar account', preheader: `We answer by ${dayRange(s(d, 'due_at').slice(0, 10), s(d, 'due_at').slice(0, 10))}.`, heading: d.kind === 'export' ? 'Your copy is on its way' : 'Your deletion request',
    blocks: [p(`Hi ${s(d, 'first')}, ${d.kind === 'export' ? 'we are putting together a copy of everything Ajar holds about you. We email you a download link' : 'we got your request to delete your Ajar account. We email you when it is done'}, by ${dayRange(s(d, 'due_at').slice(0, 10), s(d, 'due_at').slice(0, 10))} at the latest.`), p('Changed your mind? Withdraw it from your privacy page until it is done.'), btn('Open my privacy page', `${o}/account/privacy`)] }),
  account_privacy_export_ready: (d, o) => ({ subject: 'Your Ajar data is ready to download', preheader: `The link works for ${plural(n(d, 'days'), 'day')}.`, heading: 'Your copy is ready',
    blocks: [p(`Hi ${s(d, 'first')}, your copy of your Ajar data is ready. Sign in with this account, then press the button. The link works for ${plural(n(d, 'days'), 'day')} and only for you.`), btn('Download my data', `${o}/account/privacy?t=${encodeURIComponent(s(d, 'token'))}`), small('Did not ask for this? Change your password and tell our team.')] }),
  account_privacy_deleted: (d, o) => ({ subject: 'Your Ajar account is deleted', preheader: 'Your personal details are removed.', heading: 'Your account is deleted',
    blocks: [p(`Hi ${s(d, 'first')}, your Ajar account is deleted as you asked. Your profile, listings, messages and personal details are removed. Payment records the law asks us to keep stay, without your name.`), p('You are welcome back any time with a new account.'), btn('Visit Ajar', `${o}/`)] }),
  account_privacy_declined: (d, o) => ({ subject: d.kind === 'export' ? 'About your request for your Ajar data' : 'About your request to delete your Ajar account', preheader: 'Here is why, and what you can do.', heading: 'We could not do this yet',
    blocks: [p(`Hi ${s(d, 'first')}, we could not complete your request:`), { kind: 'quote', text: s(d, 'reason') }, p('Reply to this email or ask again from your privacy page once that is sorted.'), btn('Open my privacy page', `${o}/account/privacy`)] }),
  staff_privacy_request: (d, o) => ({ category: 'staff', subject: `Privacy request: ${d.kind === 'export' ? 'a copy of data' : 'delete an account'}`, preheader: `Due ${dayRange(s(d, 'due_at').slice(0, 10), s(d, 'due_at').slice(0, 10))}`, heading: 'A member made a privacy request',
    blocks: [{ kind: 'facts', rows: [['Member', s(d, 'name')], ['Asked for', d.kind === 'export' ? 'A copy of their data' : 'Deletion of their account'], ['Answer by', dayRange(s(d, 'due_at').slice(0, 10), s(d, 'due_at').slice(0, 10))]] }, btn('Open privacy requests', `${o}/staff/privacy`)] }),
  staff_privacy_due: (d, o) => ({ category: 'staff', subject: `Privacy request due soon: ${s(d, 'name')}`, preheader: `Due ${dayRange(s(d, 'due_at').slice(0, 10), s(d, 'due_at').slice(0, 10))}`, heading: 'A privacy request is due soon',
    blocks: [p(`${s(d, 'name')} asked for ${d.kind === 'export' ? 'a copy of their data' : 'their account to be deleted'}. It must be answered by ${dayRange(s(d, 'due_at').slice(0, 10), s(d, 'due_at').slice(0, 10))}.`), btn('Open privacy requests', `${o}/staff/privacy`)] }),
  renter_saved_price_drop: (d, o) => ({ subject: `Price drop: ${s(d, 'title')}`, preheader: `Now ${money(n(d, 'new_cents'), 'CAD')} a day.`, heading: 'A saved listing costs less now',
    blocks: [p(`Hi ${s(d, 'first')}, "${s(d, 'title')}", which you saved on Ajar, is now ${money(n(d, 'new_cents'), 'CAD')} a day (was ${money(n(d, 'old_cents'), 'CAD')}).`), btn('See the listing', `${o}/listing/${s(d, 'slug')}`), small('Turn these emails off on your Saved page. Your saved listings stay.')] }),
  renter_saved_back: (d, o) => ({ subject: `Back to rent: ${s(d, 'title')}`, preheader: 'A listing you saved is available again.', heading: 'A saved listing is back',
    blocks: [p(`Hi ${s(d, 'first')}, "${s(d, 'title')}", which you saved on Ajar, can be rented again.`), btn('See the listing', `${o}/listing/${s(d, 'slug')}`), small('Turn these emails off on your Saved page. Your saved listings stay.')] }),
  // R3: pickup and return checks, claims, late returns, two-way reviews
  rental_handover_done: (d, o) => ({ subject: `${d.stage === 'return' ? 'Return' : 'Pickup'} check done: ${s(d, 'title')}`, preheader: `The ${s(d, 'by')} finished the ${s(d, 'stage')} check.`, heading: `The ${d.stage === 'return' ? 'return' : 'pickup'} check is done`,
    blocks: [p(`Hi ${s(d, 'first')}, the ${s(d, 'by')} finished the ${s(d, 'stage')} check for rental ${s(d, 'number')} on Ajar, with photos where the checklist asks for them.${n(d, 'findings') ? ` ${plural(n(d, 'findings'), 'item')} marked not fine.` : ''} You can read it, and do your own check, on the rental page.`), btn('Open the rental', `${o}/account/requests/${s(d, 'id')}`)] }),
  staff_return_findings: (d, o) => ({ category: 'staff', subject: `Return findings on ${s(d, 'number')}`, preheader: s(d, 'title'), heading: 'Something was not fine at the return',
    blocks: [{ kind: 'facts', rows: [['Rental', s(d, 'number')], ['Item', s(d, 'title')], ['Checked by', s(d, 'by')], ['Not fine', (Array.isArray(d.items) ? (d.items as string[]) : []).join(', ')]] }, p('These were fine at the pickup. A claim may follow within the return window.'), btn('Open the rental', `${o}/staff/requests/${s(d, 'id')}`)] }),
  renter_damage_found: (d, o) => ({ subject: `The lister opened a claim: ${s(d, 'title')}`, preheader: 'Tell us your side.', heading: 'A claim on your rental',
    blocks: [p(`Hi ${s(d, 'first')}, the lister of "${s(d, 'title')}" opened a claim on rental ${s(d, 'number')} for ${money(n(d, 'amount_cents'), s(d, 'currency') || 'CAD')} (${CLAIM_WORDS[s(d, 'kind')] ?? 'a claim'}). Nothing is charged yet. Ajar's Trust and Safety team compare the pickup and return checks of both sides before anything is decided.`), p('Tell us your side on the claim page, with anything that helps.'), btn('Answer the claim', `${o}/account/requests/${s(d, 'id')}/claim`)] }),
  staff_claim_opened: (d, o) => ({ category: 'staff', subject: `New claim on ${s(d, 'number')}: ${money(n(d, 'amount_cents'), s(d, 'currency') || 'CAD')}`, preheader: s(d, 'title'), heading: 'A lister opened a claim',
    blocks: [{ kind: 'facts', rows: [['Rental', s(d, 'number')], ['Item', s(d, 'title')], ['Kind', CLAIM_WORDS[s(d, 'kind')] ?? 'a claim'], ['Asked', money(n(d, 'amount_cents'), s(d, 'currency') || 'CAD')]] }, p('Compare both photo sets, read the renter\'s answer, then decide.'), btn('Open the claim', `${o}/staff/claims/${s(d, 'claim_id')}`)] }),
  lister_claim_decided: (d, o) => ({ subject: `${d.approved ? 'Approved' : 'Declined'}: your claim on ${s(d, 'title')}`, preheader: d.approved ? 'It is collected from the deposit hold.' : 'Read the reason.', heading: d.approved ? 'Your claim is approved' : 'Your claim was declined',
    blocks: [p(`Hi ${s(d, 'first')}, Trust and Safety ${d.approved ? `approved ${money(n(d, 'amount_cents'), s(d, 'currency') || 'CAD')} on rental ${s(d, 'number')}. It is collected from the renter's deposit hold and added to your payout for the rental.` : `declined your claim on rental ${s(d, 'number')}.`}`), { kind: 'quote', text: s(d, 'reason') }, btn('Open the rental', `${o}/account/requests/${s(d, 'id')}`)] }),
  renter_claim_closed: (d, o) => ({ subject: `Claim closed, nothing charged: ${s(d, 'title')}`, preheader: 'Your deposit hold is let go as usual.', heading: 'The claim is closed',
    blocks: [p(`Hi ${s(d, 'first')}, the claim on rental ${s(d, 'number')} was declined by Ajar's Trust and Safety team. Nothing is charged, and your deposit hold is let go as usual.`), btn('Open my rental', `${o}/account/requests/${s(d, 'id')}`)] }),
  renter_extra_charge: (d, o) => ({ subject: `Charged from your deposit hold: ${s(d, 'title')}`, preheader: money(n(d, 'amount_cents'), s(d, 'currency') || 'CAD'), heading: 'An amount was charged from your deposit hold',
    blocks: [p(`Hi ${s(d, 'first')}, after comparing the pickup and return checks, Ajar's Trust and Safety team approved the lister's claim on rental ${s(d, 'number')}. We collected it from your deposit hold and let the rest go.`),
      { kind: 'facts', rows: [['Collected', money(n(d, 'amount_cents'), s(d, 'currency') || 'CAD')], ['Deposit hold', money(n(d, 'deposit_cents'), s(d, 'currency') || 'CAD')], ['Let go', money(Math.max(0, n(d, 'deposit_cents') - n(d, 'amount_cents')), s(d, 'currency') || 'CAD')]] },
      { kind: 'quote', text: s(d, 'reason') }, small('Think this is wrong? Reply to this email within 14 days.'), btn('Open my rental', `${o}/account/requests/${s(d, 'id')}/claim`)] }),
  renter_late_return_first: (d, o) => ({ subject: `Please return ${s(d, 'title')}`, preheader: 'It was due back.', heading: 'Your rental was due back',
    blocks: [p(`Hi ${s(d, 'first')}, "${s(d, 'title')}" (rental ${s(d, 'number')} on Ajar) was due back on ${dayRange(s(d, 'end_date'), s(d, 'end_date'))}. Please return it now, or message the lister on the rental page to agree a time. The lister may claim the late days from your deposit hold.`), btn('Message the lister', `${o}/account/requests/${s(d, 'id')}`)] }),
  renter_late_return_final: (d, o) => ({ subject: `Final notice: return ${s(d, 'title')}`, preheader: 'Return it today.', heading: 'Return it today',
    blocks: [p(`Hi ${s(d, 'first')}, "${s(d, 'title')}" (rental ${s(d, 'number')} on Ajar) is still not back. Return it today. Ajar's Trust and Safety team will call you, and the lister can claim the late days and any loss from your deposit hold.`), btn('Open my rental', `${o}/account/requests/${s(d, 'id')}`)] }),
  lister_late_return: (d, o) => ({ subject: `Not back yet: ${s(d, 'title')}`, preheader: 'We reminded the renter.', heading: 'Your item is not back yet',
    blocks: [p(`Hi ${s(d, 'first')}, rental ${s(d, 'number')} was due back on ${dayRange(s(d, 'end_date'), s(d, 'end_date'))}. We reminded the renter. When it is back, do the return check. For the late days you can open a claim from the rental page.`), btn('Open the rental', `${o}/account/requests/${s(d, 'id')}`)] }),
  staff_late_return_alert: (d, o) => ({ category: 'staff', subject: `${d.final ? 'Still not back' : 'Late return'}: ${s(d, 'number')}`, preheader: s(d, 'title'), heading: d.final ? 'A rental is still not back' : 'A rental is late',
    blocks: [{ kind: 'facts', rows: [['Rental', s(d, 'number')], ['Item', s(d, 'title')], ['Due back', dayRange(s(d, 'end_date'), s(d, 'end_date'))]] }, p(d.final ? 'Call the renter today. A to do is open.' : 'The renter and the lister were emailed.'), btn('Open the rental', `${o}/staff/requests/${s(d, 'id')}`)] }),
  lister_review_renter: (d, o) => ({ subject: `How was the renter? ${s(d, 'title')}`, preheader: 'Rate the renter for other listers.', heading: 'Rate your renter',
    blocks: [p(`Hi ${s(d, 'first')}, rental ${s(d, 'number')} is finished. Rate the renter: your review helps other listers, and it shows together with the renter's review of you, or after 14 days.`), btn('Rate the renter', `${o}/account/requests/${s(d, 'id')}`)] })
};
/** Urgent notices also go by text on the shared line (the codes the urgent setting names). Short, no business name
 *  in a greeting, and a link to the account page that has the details. */
export const URGENT_TEXT: Record<string, (d: D, o: string, link: string | null) => string> = {
  renter_booking_cancelled_by_us: (d, o) => `Sorry, your rental ${s(d, 'number')} (${s(d, 'title')}) was cancelled and your payment comes back to your card. Details: ${o}/account/requests/${s(d, 'id')}`,
  lister_booking_cancelled: (d, o) => `Rental ${s(d, 'number')} for ${s(d, 'title')} on ${dayRange(s(d, 'start_date'), s(d, 'start_date'))} was cancelled. The days are free again: ${o}/account/requests/${s(d, 'id')}`,
  renter_deposit_declined: (d, o) => `Your bank declined the deposit hold for rental ${s(d, 'number')}. Check the card has room for it before pickup: ${o}/account/requests/${s(d, 'id')}`,
  renter_payment_failed: (d, o) => `Your payment for rental ${s(d, 'number')} did not go through and nothing was charged. Try again: ${o}/account/requests/${s(d, 'id')}`,
  renter_late_return_first: (d, o) => `Rental ${s(d, 'number')} (${s(d, 'title')}) was due back. Please return it now or message the lister: ${o}/account/requests/${s(d, 'id')}`,
  renter_late_return_final: (d, o) => `Final notice: rental ${s(d, 'number')} (${s(d, 'title')}) is still not back. Return it today: ${o}/account/requests/${s(d, 'id')}`,
  rental_pickup_soon: (d, o) => `Reminder: pickup of ${s(d, 'title')} is on ${dayRange(s(d, 'start_date'), s(d, 'start_date'))}. Agree the time in the rental messages: ${o}/account/requests/${s(d, 'id')}`
};
export type EmailCode = keyof typeof TEMPLATES;
/** What the account page shows for an email (an update) and, for urgent codes only, the text. */
export interface Notice { note: string; link: string | null; sms: string | null }
export type MailBrand = StoreBrand;
/** On a store, every mention of the marketplace becomes the store's name (the store never shows Ajar). */
const rebrand = (t: string, name: string) => t.replace(/Ajar's team|the Ajar team|Ajar team/g, 'our support team').replace(/\bAjar\b/g, name);
export function renderEmail(code: string, data: D, origin: string, brand?: MailBrand | null): Rendered & Notice {
  const make = TEMPLATES[code];
  if (!make) throw new Error(`Unknown email code ${code}`);
  const o = origin.replace(/\/$/, '');
  const d = make(data, o);
  const href = d.blocks.find((b) => b.kind === 'button')?.href ?? '';
  const link = href.startsWith(o + '/') ? href.slice(o.length) : null;
  if (brand) {
    const name = brand.name.replace(/[<>&"]/g, '');
    const b = { ...d, subject: rebrand(d.subject, name), heading: rebrand(d.heading, name), preheader: rebrand(d.preheader, name), blocks: d.blocks.map((x) => ({ ...x, ...(x.text ? { text: rebrand(x.text, name) } : {}), ...(x.rows ? { rows: x.rows.map(([k, v]) => [rebrand(k, name), rebrand(v, name)] as [string, string]) } : {}) })) };
    const sms = URGENT_TEXT[code]?.(data, o, link);
    return { ...render({ ...b, category: b.category ?? 'transactional' }, o, brand), note: b.preheader, link, sms: sms ? rebrand(sms, name) : null };
  }
  return { ...render({ ...d, category: d.category ?? 'transactional' }, o), note: d.preheader, link, sms: URGENT_TEXT[code]?.(data, o, link) ?? null };
}
