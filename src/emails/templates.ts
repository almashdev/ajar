import { render, type Block, type EmailDoc, type Rendered } from './layout.ts';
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
  rent_request_accepted: (d, o) => ({ subject: `Accepted: ${s(d, 'title')}`, preheader: 'Our team will confirm and send the payment link.', heading: 'The lister said yes',
    blocks: [p(`Good news, ${s(d, 'renter_first')}. Our team confirms the rental next and sends you a payment link. Nothing is booked until you pay through that link.`), requestFacts(d), btn('See my request', `${o}/account/requests/${s(d, 'id')}`)] }),
  rent_request_declined: (d, o) => ({ subject: `Your request for ${s(d, 'title')}`, preheader: 'The lister cannot do these days.', heading: 'The lister cannot do these days',
    blocks: [p(`Hi ${s(d, 'renter_first')}, the lister declined this request.`), ...(d.note ? [{ kind: 'quote', text: s(d, 'note') } as Block] : []), p('Other listers nearby may have the same item.'), btn('Find another one', `${o}/rent`)] }),
  rent_request_confirmed: (d, o) => ({ subject: `Confirmed: ${s(d, 'title')}`, preheader: 'Your rental is confirmed.', heading: 'Your rental is confirmed',
    blocks: [p(`Hi ${s(d, 'renter_first')}, your rental is confirmed. Our team will share the pickup details with you.`), requestFacts(d), btn('See my request', `${o}/account/requests/${s(d, 'id')}`)] }),
  game_code: (d, o) => ({ subject: `Your Ajar code: ${s(d, 'code')}`, preheader: s(d, 'label'), heading: 'Your prize is saved',
    blocks: [p(`Hi ${s(d, 'name')}, you won ${s(d, 'label')}.`), { kind: 'facts', rows: [['Code', s(d, 'code')], ['Good until', dayRange(s(d, 'expires_at').slice(0, 10), s(d, 'expires_at').slice(0, 10))]] }, p('Keep this email. The code applies when you pay for your first rental.'), btn('Find something to rent', `${o}/rent`)] }),
  staff_rent_request_new: (d, o) => ({ category: 'staff', subject: `New rent request ${s(d, 'number')}`, preheader: s(d, 'title'), heading: `Rent request ${s(d, 'number')}`,
    blocks: [requestFacts(d), p('The lister has been emailed. Step in if there is no answer.'), btn('Open the request', `${o}/staff/requests/${s(d, 'id')}`)] }),
  staff_request_waiting: (d, o) => ({ category: 'staff', subject: `Waiting for an answer: ${s(d, 'number')}`, preheader: 'The lister has not answered.', heading: `Request ${s(d, 'number')} is waiting`,
    blocks: [p(`The lister has not answered the request for "${s(d, 'title')}". Call the lister or answer for them.`), btn('Open the request', `${o}/staff/requests/${s(d, 'id')}`)] }),
  staff_request_accepted: (d, o) => ({ category: 'staff', subject: `Accepted, confirm and send the payment link: ${s(d, 'number')}`, preheader: s(d, 'title'), heading: `Request ${s(d, 'number')} was accepted`,
    blocks: [requestFacts(d), p('Confirm the rental and send the renter the payment link.'), btn('Open the request', `${o}/staff/requests/${s(d, 'id')}`)] }),
  staff_listing_ready_for_review: (d, o) => ({ category: 'staff', subject: `Listing to review: ${s(d, 'title')}`, preheader: s(d, 'reason'), heading: 'A listing is waiting for review',
    blocks: [{ kind: 'facts', rows: [['Listing', s(d, 'title')], ['Why', s(d, 'reason')]] }, btn('Open the review queue', `${o}/staff/listings`)] }),
  staff_lister_ready_for_review: (_d, o) => ({ category: 'staff', subject: 'A new lister profile to review', preheader: 'Approve or decline.', heading: 'A lister profile is waiting',
    blocks: [p('A new lister sent in their profile.'), btn('Open the lister queue', `${o}/staff/listers`)] }),
  staff_lead_new: (d, o) => ({ category: 'staff', subject: `New lead from the ${s(d, 'form')} form`, preheader: 'Take it or assign it.', heading: 'A new lead came in',
    blocks: [p('Open it to see the details and take it.'), btn('Open the lead', `${o}/staff/leads/${s(d, 'id')}`)] }),
  staff_site_health: (d, o) => ({ category: 'staff', subject: `Ajar site health: ${s(d, 'problem')}`, preheader: 'A check failed.', heading: 'A site check failed',
    blocks: [{ kind: 'facts', rows: [['Check', s(d, 'problem')], ['Since', s(d, 'since')]] }, btn('Open the admin page', `${o}/admin`)] })
};
export type EmailCode = keyof typeof TEMPLATES;
export function renderEmail(code: string, data: D, origin: string): Rendered {
  const make = TEMPLATES[code];
  if (!make) throw new Error(`Unknown email code ${code}`);
  const d = make(data, origin.replace(/\/$/, ''));
  return render({ ...d, category: d.category ?? 'transactional' }, origin.replace(/\/$/, ''));
}
