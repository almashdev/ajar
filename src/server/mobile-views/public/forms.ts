import type { Block, Field, Item } from '@almash/kit/native-app/view';
import { linkTokenHash, isLinkToken } from '@almash/kit/src/payments/paylink.ts';
import { api, said } from '@/lib/db/repo';
import { appUrl } from '@/lib/env';
import { CONDITIONS, day, dayRange, money, perDay, plural, dayWord, when } from '@/lib/format';
import { invoiceState, type Invoice } from '@/features/money/words';
import { boot, setting } from '@/server/site';
import { validUnsub } from '@/server/unsub';
import { withinLimit } from '@/server/account';
import { gateWords } from '@almash/kit/leads';
import { appLead, boxRules } from '@/server/leads';
import { sendLead } from '@/server/actions/lead';
import { bookCall, cancelCall } from '@/server/actions/call-booking';
import { CALL_TOPICS } from '@/features/leads/names';
import { slotDays, type CallSlots } from '@/features/leads/call-slots';
import type { Booked } from '@/app/(site)/book-a-call/[id]/page';
import { caught, done, formData, gone, refuse, run, view, type Ctx } from '../registry';

const media = (key: string) => `${appUrl()}/media/${key}`;

export const leadForm = (cta: string, ask: string, name = 'contact'): Block => caught({
  t: 'form', id: 'lead', submit: { act: 'send', label: cta },
  fields: [
    { id: 'name', kind: 'text', label: 'Your name', required: true },
    { id: 'email', kind: 'email', label: 'Email' },
    { id: 'phone', kind: 'text', label: 'Mobile number', hint: 'Leave an email or a number, whichever you prefer.' },
    { id: 'message', kind: 'long', label: ask }
  ]
}, name);
/** The website's lead action. The app has no robot check, so it has its own limits: per address and over all apps. */
export const sendAppLead = (form: string, path: string) => async (c: Ctx) => {
  if (!(await withinLimit('app-lead', 5, '1 hour')) || !(await withinLimit('app-lead-all', 100, '1 hour', 'all'))) return refuse('rate', 'Too many messages just now. Wait a while and try again.', 429);
  return done(await sendLead(formData({ name: c.body.name, email: c.body.email, phone: c.body.phone, message: c.body.message, form, path })));
};

view({
  route: '/contact', auth: 'public',
  get: async () => {
    const b = await boot(), line = setting(b, 'shared_line_e164', '');
    return { title: 'Contact the team', path: '/contact', blocks: [
      { t: 'quiet', text: 'A person on our team reads every message.' },
      ...(line ? [{ t: 'button', label: 'Call us', to: `tel:${line}` } as Block, { t: 'button', label: 'Text us', to: `sms:${line}`, kind: 'quiet' } as Block] : []),
      ...(setting(b, 'meetings_on', false) ? [{ t: 'button', label: 'Choose a time for a call', to: '/book-a-call', kind: 'quiet' } as Block] : []),
      leadForm('Send message', 'How can we help?'),
      { t: 'rich', quiet: true, parts: [{ text: 'We use this to reply and to send Ajar news now and then. Unsubscribe with one click. See the ' }, { text: 'privacy policy', to: '/privacy' }, { text: '.' }] },
      { t: 'quiet', text: 'About a live rental, a pickup or a return? Say so in your message and it goes to our Trust and Safety team first.' }
    ] };
  },
  acts: {
    send: sendAppLead('contact', '/contact'),
    // what every form and gallery of the app asks for: the phone box's rules, a contact typed and not sent, a number given
    box: async (c) => ({ pass: !!c.member, rules: boxRules(await boot()), words: gateWords('Ajar') }) as object,
    // the app has no cookie notice, so an unsent form is kept only for a member who has marketing messages on
    lead: async (c) => { if (c.body.op === 'typed' && !c.member?.marketing_email) return {}; const r = await appLead(c.body); return r.status >= 400 ? refuse(r.status === 429 ? 'rate' : 'bad_request', String(r.body.message ?? 'That did not work. Try again.'), r.status) : {}; }
  }
});

// A call with our team at a time the person chooses (0292), and the page our email about it opens.
view({
  route: '/book-a-call', auth: 'public',
  get: async (c) => {
    const s = await api<CallSlots>('meeting_slots'), times = slotDays(s.slots).flatMap((d) => d.times.map((t) => ({ value: t.at, label: `${d.day}, ${t.label}` }))), m = c.member;
    return { title: 'Book a call', path: '/book-a-call', blocks: times.length ? [
      { t: 'quiet', text: `Choose a time and we call you. It takes about ${s.minutes} minutes.` },
      { t: 'form', id: 'call', submit: { act: 'book', label: 'Book the call' }, fields: [
        { id: 'at', kind: 'select', label: 'Time (Toronto)', required: true, options: times },
        { id: 'name', kind: 'text', label: 'Your name', required: true, value: m?.name ?? '' }, { id: 'phone', kind: 'text', label: 'Phone number we call', required: true, value: m?.phone ?? '' }, { id: 'email', kind: 'email', label: 'Email', required: true, value: m?.email ?? '' },
        { id: 'topic', kind: 'select', label: 'What is it about?', value: 'renting', options: Object.entries(CALL_TOPICS).map(([value, label]) => ({ value, label })) },
        { id: 'note', kind: 'long', label: 'Anything we should know first? (optional)' }] },
      { t: 'quiet', text: 'We use this for the call only, and send one email with the time and a link to cancel.' }
    ] : [{ t: 'p', text: 'No times are open now. Write to us and leave your number: a person calls you.' }, { t: 'button', label: 'Write to us', to: '/contact' }] };
  },
  acts: { book: async (c) => ((await withinLimit('app-call-all', 60, '1 hour', 'all')) ? run(bookCall)(c) : refuse('rate', 'Too many bookings just now. Wait a while and try again.', 429)) }
});
view({
  route: '/book-a-call/:id', auth: 'public',
  get: async (c) => {
    const id = c.params.id ?? '', m = /^[0-9a-f-]{36}$/.test(id) ? await api<Booked | null>('meeting', { id }) : null;
    if (!m) return gone();
    const on = m.status === 'booked' && !m.over;
    return { title: m.status === 'cancelled' ? 'This call is cancelled' : m.over ? 'This call is over' : 'Your call is booked', path: `/book-a-call/${id}`, blocks: [
      ...(on ? [{ t: 'quiet', text: 'A person on our team calls the number you gave.' } as Block] : []),
      { t: 'kv', rows: [['When', `${when(m.starts_at)}, Toronto time`], ['About', CALL_TOPICS[m.topic] ?? '']] },
      on ? { t: 'button', label: 'Cancel the call', kind: 'quiet', act: { act: 'cancel', label: 'Cancel the call', params: { id }, confirm: 'Cancel this call?' } } : { t: 'button', label: 'Choose another time', to: '/book-a-call' }
    ] };
  },
  acts: { cancel: run(cancelCall) }
});

// Report a listing, a person or a message (both stores ask for it in an app where people write to each other). It reaches the
// team the way the contact form does, with the page it is about, so nothing new has to be watched.
const ABOUT = /^\/(listing\/[a-z0-9-]{1,120}|account\/requests\/[0-9a-f-]{36})$/;
const REASONS = ['It looks like a scam', 'It is not allowed or not safe', 'Rude or unwanted messages', 'It is not theirs to rent', 'Something else'];
view({
  route: '/report', auth: 'public',
  get: async (c) => {
    const about = c.query.get('about') ?? '';
    if (!ABOUT.test(about)) return gone();
    return { title: 'Report a problem', path: '/report', blocks: [
      { t: 'quiet', text: 'Our team reads every report and can hide a listing or suspend an account. The other person is not told who reported it.' },
      { t: 'form', id: 'report', submit: { act: 'send', label: 'Send the report', params: { about } }, fields: [
        { id: 'reason', kind: 'select', label: 'What is wrong?', required: true, options: REASONS.map((x) => ({ value: x, label: x })) }, { id: 'message', kind: 'long', label: 'What happened? (optional)' },
        ...(c.member ? [] : [{ id: 'name', kind: 'text', label: 'Your name', required: true } as Field, { id: 'email', kind: 'email', label: 'Email', required: true } as Field])] },
      { t: 'quiet', text: 'In danger, or something was stolen? Call the police first, then tell us.' }
    ] };
  },
  acts: {
    send: async (c) => {
      const about = String(c.body.about ?? ''), reason = String(c.body.reason ?? '');
      if (!ABOUT.test(about) || !REASONS.includes(reason)) return refuse('bad_request', 'Choose what is wrong first.');
      const m = c.member, message = `Report about ${appUrl()}${about}: ${reason}. ${String(c.body.message ?? '').slice(0, 1500)}`.trim();
      const r = await sendAppLead('contact', about)({ ...c, body: { name: m?.name ?? c.body.name, email: m?.email ?? c.body.email, phone: '', message } });
      return 'message' in r ? { ...r, message: 'Thank you. Our team looks at it and writes to you if we need more.' } : r;
    }
  }
});

interface Compared { slug: string; category_id: string | null; title: string; price_day_cents: number; price_week_cents: number | null; price_hour_cents: number | null; deposit_cents: number; min_days: number; condition: string; place: string; instant_book: boolean; rating: { count: number; average: number | null }; attributes: Record<string, string> }
// Compare up to four listings. The app keeps the chosen list (apps/ajar-native/src/screens/Compare.tsx) and asks ?ids=.
view({
  route: '/compare', auth: 'public',
  get: async (c) => {
    const ids = (c.query.get('ids') ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean).slice(0, 4);
    let rows: Compared[] = [], err = '';
    if (ids.length) { try { rows = await api<Compared[]>('compare', { slugs: ids }); } catch (e) { err = said(e); } }
    if (!rows.length) return { title: 'Compare rentals', path: '/compare', blocks: [...(err ? [{ t: 'note', tone: 'bad', text: err } as Block] : []), { t: 'p', text: 'Press Compare on up to four listings, then open this screen to see them side by side.' }, { t: 'button', label: 'Browse rentals', to: '/rent' }] };
    const keys = [...new Set(rows.flatMap((r) => Object.keys(r.attributes)))];
    const stays = rows.every((r) => r.category_id === 'stays');
    const yes = (v: string | undefined) => (v === 'yes' ? 'Yes' : v === 'no' ? 'No' : v ?? '');
    const line = (label: string, f: (r: Compared) => string) => [label, ...rows.map(f)];
    const items: Item[] = rows.map((r) => ({ id: r.slug, title: r.title, to: `/listing/${r.slug}` }));
    return { title: 'Compare rentals', path: '/compare', blocks: [
      { t: 'table', head: ['', ...rows.map((r) => r.title)], rows: [
        line(stays ? 'Per night' : 'Per day', (r) => (r.category_id === 'stays' && !stays ? perDay(r.price_day_cents, r.category_id) : money(r.price_day_cents))), line('Per week', (r) => (r.price_week_cents ? money(r.price_week_cents) : 'None')), line('Per hour', (r) => (r.price_hour_cents ? money(r.price_hour_cents) : 'None')),
        line('Deposit hold', (r) => (r.deposit_cents ? money(r.deposit_cents) : 'None')), line('Shortest rental', (r) => plural(r.min_days, dayWord(r.category_id))), line('Condition', (r) => CONDITIONS[r.condition] ?? ''),
        line('Pickup area', (r) => r.place), line('Instant book', (r) => (r.instant_book ? 'Yes' : 'No')), line('Reviews', (r) => (r.rating.count ? `${Number(r.rating.average).toFixed(1)} of 5 (${r.rating.count})` : 'None yet')),
        ...keys.map((k) => line(k, (r) => yes(r.attributes[k])))] },
      { t: 'list', title: 'Open a listing', items },
      { t: 'chips', items: rows.map((r) => ({ label: `Remove ${r.title}`, to: `/compare?remove=${r.slug}` })) }
    ] };
  }
});

// Money stays out of the app: the payment link's facts can be read, never signed or paid here. The emailed /pay links
// open in the phone's browser (they are left out of the app's links).
view({
  route: '/pay/:token', auth: 'public',
  get: async (c) => {
    const token = c.params.token ?? '';
    if (!isLinkToken(token)) return gone();
    const v = await api<{ number: string; title: string; slug: string; start_date: string; end_date: string; total_cents: number; currency: string } | null>('pay_view', { token_sha256: await linkTokenHash(token) });
    return { title: 'Pay for your rental', blocks: [
      ...(v ? [{ t: 'kv', rows: [['Item', v.title], ['Days', dayRange(v.start_date, v.end_date)], ['Total', money(v.total_cents, v.currency)], ['Request', v.number]] } as Block, { t: 'button', label: 'See the listing', kind: 'quiet', to: `/listing/${v.slug}` } as Block] : []),
      { t: 'note', tone: 'accent', text: 'The app does not take payments. To sign the terms and pay, open the payment link from your email in your phone’s browser.' }
    ] };
  }
});

// an invoice from Finance: read here, paid on the website (0290)
view({
  route: '/invoice/:key', auth: 'public',
  get: async (c) => {
    const key = c.params.key ?? '', i = /^[0-9a-f-]{36}$/.test(key) ? await api<Invoice | null>('invoice_view', { key }) : null;
    if (!i) return gone();
    return { title: `Invoice ${i.number}`, blocks: [
      { t: 'kv', rows: [['For', [i.to_company, i.to_name].filter(Boolean).join(', ')], ...i.lines.map((l): [string, string] => [l.qty === 1 ? l.text : `${l.text} (${l.qty} at ${money(l.unit_cents)})`, money(l.cents)]), ['GST/HST', money(i.tax_cents)], ['Total', money(i.total_cents)], ['Pay by', day(i.due_on)], ['State', i.paid_at ? `Paid ${day(i.paid_at)}` : invoiceState(i)], ...(i.gst_number ? [['GST/HST number', i.gst_number] as [string, string]] : [])] },
      ...(i.note ? [{ t: 'p', text: i.note } as Block] : []),
      ...(i.status === 'sent' ? [{ t: 'note', tone: 'accent', text: 'The app does not take payments. To pay, open the link from your email in your phone’s browser.' } as Block] : []) ] };
  }
});

// a document is read and signed on the website: the emailed links open in the phone's browser too
view({ route: '/sign/:token', auth: 'public', get: async () => ({ title: 'Sign a document', blocks: [{ t: 'note', tone: 'accent', text: 'To read and sign, open the link from your email in your phone’s browser.' }] }) });

view({
  route: '/unsubscribe', auth: 'public',
  get: async (c) => {
    const e = c.query.get('e'), ok = validUnsub(e, c.query.get('t'));
    if (ok) await api('unsubscribe', { email: e });
    return { title: ok ? 'You are unsubscribed' : 'This link is not valid', blocks: [
      ok ? { t: 'note', tone: 'ok', text: `We will not send Ajar news or offers to ${e}. Emails about your account or a rental still arrive.` } : { t: 'note', tone: 'bad', text: 'Open the unsubscribe link from the email again, or change this in your account.' },
      { t: 'button', label: 'Back to Ajar', kind: 'quiet', to: '/' }
    ] };
  }
});
