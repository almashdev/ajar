import type { Block, Field, ViewDoc } from '@almash/kit/native-app/view';
import { safeNext } from '@almash/kit/src/security/safe-next.ts';
import { api } from '@/lib/db/repo';
import { dayRange, money, plural } from '@/lib/format';
import { boot } from '@/server/site';
import { withinLimit } from '@/server/account';
import { becomeLister, confirmEmail, createAccount, sendLink, signIn, updatePassword } from '@/server/actions/auth';
import { answerByToken, reviewRental } from '@/server/actions/request';
import { askItem, claimBusiness, removeBusiness } from '@/server/actions/sourcing';
import { alternatives, comingWeekend, kindLabel, whereOf } from '@/features/shops/match';
import { priceLine, priceText } from '@/features/shops/stock';
import { readShops } from '@/server/shops';
import { todayIso } from '@/lib/dates';
import { shopCards } from './shops';
import type { ListerField } from '@/features/account/ListerForm';
import { done, formData, gone, refuse, run, view, type Ctx } from '../registry';

// Sign-in, sign-up and the pages an email link opens. Every write is the website's own action.
const nextOf = (c: Ctx) => safeNext(c.query.get('next'), '');
const withNext = (path: string, next: string) => (next ? `${path}?next=${encodeURIComponent(next)}` : path);
const signedOut = (title: string, path: string): ViewDoc => ({ title, blocks: [{ t: 'p', text: 'Sign in to continue.' }, { t: 'button', label: 'Sign in', kind: 'primary', to: withNext('/sign-in', path) }] });
const email = { id: 'email', kind: 'email', label: 'Email', required: true } as const;

view({
  route: '/sign-in', auth: 'public',
  get: async (c): Promise<ViewDoc> => {
    const next = nextOf(c);
    if (c.member) return { title: 'You are signed in', blocks: [{ t: 'button', label: 'Continue', kind: 'primary', to: next || '/account' }] };
    return { title: 'Sign in', path: '/sign-in', blocks: [
      { t: 'quiet', text: 'For renters and listers. One account does both.' },
      { t: 'form', id: 'sign-in', submit: { act: 'signin', label: 'Sign in', params: { next } }, fields: [email, { id: 'password', kind: 'password', label: 'Password', required: true }] },
      { t: 'button', label: 'Forgot your password?', kind: 'quiet', to: '/reset-password' },
      { t: 'h3', text: 'Email me a sign-in link instead' },
      { t: 'form', id: 'link', submit: { act: 'link', label: 'Email me a link', params: { kind: 'link' } }, fields: [email] },
      { t: 'button', label: 'New here? Create an account', kind: 'quiet', to: withNext('/create-account', next) }
    ] };
  },
  acts: { signin: run(signIn), link: run(sendLink) }
});

view({
  route: '/create-account', auth: 'public',
  get: async (c): Promise<ViewDoc> => {
    const next = nextOf(c);
    if (c.member) return { title: 'You are signed in', blocks: [{ t: 'button', label: 'Continue', kind: 'primary', to: next || '/account' }] };
    return { title: 'Create an account', path: '/create-account', blocks: [
      { t: 'quiet', text: 'Free. Rent from people nearby, list what you own, or both.' },
      { t: 'form', id: 'create', submit: { act: 'create', label: 'Create my account', params: { next, ref: /^[A-Za-z0-9]{8}$/.test(c.query.get('ref') ?? '') ? c.query.get('ref')! : '' } }, fields: [
        { id: 'name', kind: 'text', label: 'Your name', required: true, hint: 'The other side sees your first name only.' }, email,
        { id: 'password', kind: 'password', label: 'Password (at least 10 characters)', required: true }] },
      { t: 'rich', quiet: true, parts: [{ text: 'By creating an account you agree to the ' }, { text: 'terms of use', to: '/terms' }, { text: ' and the ' }, { text: 'privacy policy', to: '/privacy' }, { text: '. We email you about your account and Ajar news now and then; unsubscribe with one click.' }] },
      { t: 'button', label: 'Already have one? Sign in', kind: 'quiet', to: withNext('/sign-in', next) }
    ] };
  },
  acts: {
    // the app has no robot check, so it has its own limits: per address and over all apps
    create: async (c) => {
      if (!(await withinLimit('app-signup', 5, '1 hour')) || !(await withinLimit('app-signup-all', 60, '1 hour', 'all'))) return refuse('rate', 'Too many new accounts just now. Wait a while and try again.', 429);
      return done(await createAccount(formData(c.body)));
    }
  }
});

view({
  route: '/reset-password', auth: 'public',
  get: async () => ({ title: 'Reset your password', path: '/reset-password', blocks: [
    { t: 'quiet', text: 'We email you a link to choose a new one.' },
    { t: 'form', id: 'reset', submit: { act: 'send', label: 'Email me the link', params: { kind: 'reset' } }, fields: [email] },
    { t: 'button', label: 'Back to sign in', kind: 'quiet', to: '/sign-in' }
  ] }),
  acts: { send: run(sendLink) }
});

view({
  route: '/update-password', auth: 'public',
  get: async (c) => ({ title: c.query.get('new') ? 'Choose a password' : 'Choose a new password', blocks: [
    ...(c.query.get('new') ? [{ t: 'note', tone: 'ok', text: 'Your email is confirmed. Choose a password to finish your account.' } as Block] : []),
    { t: 'form', id: 'update', submit: { act: 'save', label: 'Save and sign in', params: { token: c.query.get('token') ?? '' } }, fields: [{ id: 'password', kind: 'password', label: 'New password (at least 10 characters)', required: true }] }
  ] }),
  acts: { save: run(updatePassword) }
});

view({
  route: '/verify-email', auth: 'public',
  // opening the page changes nothing: the button does (the website's own action)
  get: async (c) => {
    const token = c.query.get('token') ?? '';
    if (c.query.get('done')) return { title: 'Your email is confirmed', blocks: [
      { t: 'note', tone: 'ok', text: 'Thank you. You can publish listings and send rent requests now.' },
      c.member ? { t: 'button', label: 'Open my account', kind: 'primary', to: '/account' } : { t: 'button', label: 'Sign in', kind: 'primary', to: '/sign-in' }, { t: 'button', label: 'Browse rentals', kind: 'quiet', to: '/rent' }
    ] };
    if (!token) return { title: 'Confirm your email', blocks: [{ t: 'note', tone: 'bad', text: 'This link is not complete. Open it from the email again, or send a new one from your account.' }, { t: 'button', label: 'Open my account', to: '/account' }] };
    return { title: 'Confirm your email', blocks: [
      { t: 'p', text: 'Press the button to confirm that this email address is yours.' },
      { t: 'button', label: 'Confirm my email', kind: 'primary', act: { act: 'confirm', label: 'Confirm my email', params: { token } } },
      ...(c.member ? [] : [{ t: 'quiet', text: 'You choose a password next and fill in your profile. Made the account yourself? Sign in first and everything you filled in stays.' }, { t: 'button', label: 'Sign in first', kind: 'quiet', to: withNext('/sign-in', `/verify-email?token=${encodeURIComponent(token)}`) }] as Block[])
    ] };
  },
  acts: { confirm: run(confirmEmail) }
});

view({ route: '/answer/done', auth: 'public', get: async () => ({ title: 'Your answer is sent', blocks: [{ t: 'note', tone: 'ok', text: 'Thank you. The renter has been told by email.' }, { t: 'button', label: 'Open my account', to: '/account' }] }) });
view({
  route: '/answer/:token', auth: 'public',
  get: async (c) => {
    const token = c.params.token ?? '';
    const r = await api<{ number: string; title: string; start_date: string; end_date: string; days: number; subtotal_cents: number; currency: string; other_first: string } | null>('request_token_peek', { token });
    if (!r) return { title: 'This link is no longer active', blocks: [{ t: 'p', text: 'The request was already answered, or the link has expired.' }, { t: 'button', label: 'Open my account', to: '/account' }] };
    const asked = c.query.get('do');
    const act = asked === 'decline' ? 'decline' : asked === 'needs_info' ? 'needs_info' : 'accept';
    const words = { accept: ['Accept this request', 'Yes, accept'], decline: ['Decline this request', 'Decline'], needs_info: ['Ask the renter a question', 'Send my question'] }[act] as [string, string];
    return { title: words[0], blocks: [
      { t: 'p', text: `${r.other_first} wants to rent "${r.title}".` },
      { t: 'kv', rows: [['Days', `${dayRange(r.start_date, r.end_date)} (${plural(r.days, 'day')})`], ['Rental', money(r.subtotal_cents, r.currency)], ['Request', r.number]] },
      { t: 'form', id: 'answer', submit: { act: 'answer', label: words[1], params: { token, action: act } }, fields: [{ id: 'note', kind: 'long', label: act === 'needs_info' ? 'Your question' : 'Note to the renter (optional)', required: act === 'needs_info', hint: 'Phone numbers and emails are hidden.' }] },
      { t: 'chips', items: (['accept', 'decline', 'needs_info'] as const).filter((x) => x !== act).map((x) => ({ label: x === 'accept' ? 'Accept instead' : x === 'decline' ? 'Decline instead' : 'Ask a question instead', to: `/answer/${token}?do=${x}` })) }
    ] };
  },
  acts: { answer: run(answerByToken) }
});

view({
  route: '/ask/:item', auth: 'public',
  get: async (c) => {
    const item = c.params.item ?? '';
    if (!/^[0-9a-f-]{36}$/.test(item)) return gone();
    const [[x], r] = await Promise.all([api<Array<{ id: string; title: string; business: string; slug: string; place: string; place_id: string; category_id: string; joined: boolean; chase: boolean; real: boolean; day: number | null; weekend: number | null; week: number | null; flat: number | null; read_at: string }>>('source_items', { item_id: item }), readShops()]);
    if (!x) return gone();
    const shop = r.shops.find((s) => s.slug === x.slug), tag = shop?.items.find((i) => i.id === x.id)?.tag, what = tag ? kindLabel(r, tag).toLowerCase() : (x.real ? x.title : x.title.toLowerCase());
    if (c.query.get('sent')) {
      const more = shop ? alternatives(r, shop, x.id, 6, x.category_id) : [];
      return { title: 'Your request is in', blocks: [
        { t: 'note', tone: 'ok', text: `You asked ${x.business} about ${what}. ${x.joined ? 'The shop has your request and answers on Ajar.' : 'The shop has not joined Ajar yet, so our support team phones it for you.'} We email you as soon as there is news.` },
        { t: 'button', label: 'See my requests', kind: 'primary', to: '/account/leads' },
        ...(more.length ? [{ t: 'h2', text: 'Ask another shop too' } as Block, { t: 'quiet', text: 'Asking two or three gives you a better chance. It is free.' } as Block, ...shopCards(r, more)] : [])
      ] };
    }
    const days = comingWeekend(todayIso());
    return { title: `Ask about ${what}`, blocks: [
      { t: 'button', label: x.business, kind: 'quiet', to: `/shops/${x.slug}` },
      { t: 'p', text: `${shop ? whereOf(shop) : x.place}. ${x.joined ? 'This shop is on Ajar and answers here.' : 'This shop has not joined Ajar yet, so an answer is not certain. Our support team sees your request.'}${x.chase ? (x.joined ? ' If nobody has answered within the hour (we skip the night), we ask the next nearest similar item. The first yes wins, and you can stop it.' : ' In the day we also ask people on Ajar nearby with a similar item. The first yes wins, and you can stop it.') : ''}` },
      ...(x.real && priceText(x) ? [{ t: 'p', text: `${priceLine(x)}. This is the shop\u2019s own price. The shop confirms it with your dates.` } as Block] : []),
      ...(c.member
        ? [{ t: 'form', id: 'ask', submit: { act: 'ask', label: 'Send my request', params: { item_id: x.id } }, fields: [{ id: 'start', kind: 'date', label: 'First day', required: true, value: days[0] }, { id: 'end', kind: 'date', label: 'Last day', required: true, value: days[1] }, { id: 'message', kind: 'long', label: 'What do you need? (optional)', hint: 'Phone numbers and emails are hidden.' }] } as Block, { t: 'quiet', text: 'We put in the coming weekend. Change it to your days. Sending is free and books nothing.' } as Block]
        : [{ t: 'button', label: 'Sign in to ask', kind: 'primary', to: withNext('/sign-in', `/ask/${x.id}`) } as Block]),
      { t: 'button', label: `More to rent in ${x.place}`, kind: 'quiet', to: `/in/${x.place_id}` }
    ] };
  },
  acts: { ask: run(askItem) }
});

view({
  route: '/claim/:token', auth: 'public',
  get: async (c) => {
    const token = c.params.token ?? '';
    const b = await api<{ business: string; place: string; items: string[]; stock: number; can_claim: boolean } | null>('source_claim_peek', { token });
    if (!b) return { title: 'This link is no longer active', blocks: [{ t: 'p', text: 'The link was already used, has expired, or the business was removed.' }, { t: 'button', label: 'Sign in to see your leads', to: withNext('/sign-in', '/account/leads') }, { t: 'button', label: 'Contact the team', kind: 'quiet', to: '/contact' }] };
    const remove = { act: 'remove', label: 'Remove my business from Ajar', kind: 'danger' as const, confirm: `We take ${b.business} and its items off Ajar and never email it again.`, params: { token } };
    return { title: `${b.business} on Ajar`, blocks: [
      { t: 'p', text: `Renters in ${b.place} can ask for your items. The account and the leads are free.` },
      { t: 'p', text: `What renters see: ${b.items.join(', ')}. ${b.stock ? `We make a draft listing from each of the ${b.stock} items on your website. Only you see the drafts: check them, add photos and publish the ones you want.` : 'Add prices and photos after you sign in.'}` },
      { t: 'button', label: 'Claim my free account', kind: 'primary', act: { act: 'claim', label: 'Claim my free account', params: { token } } },
      { t: 'button', label: remove.label, kind: 'quiet', act: remove }
    ] };
  },
  acts: { claim: run(claimBusiness), remove: run(removeBusiness) }
});

view({
  route: '/become-a-lister', auth: 'public',
  get: async (c): Promise<ViewDoc> => {
    const a = c.member;
    if (!a) return signedOut('Become a lister', '/become-a-lister');
    const [form, b] = await Promise.all([api<{ fields: ListerField[]; approval: boolean }>('lister_form'), boot()]);
    const type = (c.query.get('type') ?? a.lister_type) === 'business' ? 'business' : 'individual';
    const answers: Record<string, string> = { ...a.lister_answers, phone: a.phone ?? '' };
    const fields = form.fields.filter((f) => f.lister_type === 'all' || f.lister_type === type).flatMap((f): Field[] => {
      const label = f.state === 'required' ? f.label : `${f.label} (optional)`;
      if (f.kind === 'categories') return b.categories.map((x, i) => ({ id: `f_${f.key}__${i}`, kind: 'switch' as const, label: x.name, value: (answers[f.key] ?? '').includes(x.name) }));
      return [{ id: `f_${f.key}`, kind: f.kind === 'textarea' ? 'long' as const : 'text' as const, label, value: answers[f.key] ?? '', required: f.state === 'required', ...(f.help ? { hint: f.help } : {}) }];
    });
    return { title: 'Become a lister', path: '/become-a-lister', blocks: [
      { t: 'quiet', text: a.lister_status === 'approved' ? 'Your lister profile is active. Change it any time.' : form.approval ? 'Tell us a little about you. Our team reviews new lister profiles, usually within a day.' : 'Tell us a little about you and start listing.' },
      { t: 'chips', items: [{ label: 'I am listing as a person', to: '/become-a-lister?type=individual', on: type === 'individual' }, { label: 'I am listing as a business', to: '/become-a-lister?type=business', on: type === 'business' }] },
      { t: 'form', id: 'lister', submit: { act: 'save', label: 'Save my lister profile', params: { type } }, fields }
    ] };
  },
  acts: {
    save: async (c) => {
      if (!c.member) return refuse('auth', 'Sign in to continue.', 401);
      const fd = new FormData();
      const names = (await boot()).categories.map((x) => x.name);
      for (const [k, v] of Object.entries(c.body)) {
        const cat = /^(f_.+)__(\d+)$/.exec(k);
        if (cat) { const name = names[Number(cat[2])]; if (v === true && name) fd.append(cat[1]!, name); } else fd.append(k, String(v));
      }
      return done(await becomeLister(fd));
    }
  }
});

view({
  route: '/review/:id', auth: 'public',
  get: async (c) => {
    const id = c.params.id ?? '';
    if (!/^[0-9a-f-]{36}$/.test(id)) return gone();
    if (!c.member) return signedOut('Review your rental', `/review/${id}`);
    const [v, rs] = await Promise.all([api<{ role: 'lister' | 'renter'; request: { number: string; title: string; status: string }; review: unknown } | null>('request_view', { account_id: c.member.id, id }), api<{ listing_review: { status: string } | null; blind_days: number } | null>('review_state', { account_id: c.member.id, id })]);
    if (!v) return gone();
    const rental: Block = { t: 'button', label: `Open rental ${v.request.number}`, to: `/account/requests/${id}` };
    if (v.role !== 'renter') return { title: 'Review your rental', blocks: [rental] };
    if (v.review || rs?.listing_review) return { title: `How was ${v.request.title}?`, blocks: [{ t: 'note', tone: 'ok', text: `Thank you. Your review is in${rs?.listing_review?.status === 'waiting' ? `: it shows once the lister rates you too, or after ${rs.blind_days} days` : ''}.` }, rental] };
    if (v.request.status !== 'closed') return { title: `How was ${v.request.title}?`, blocks: [{ t: 'p', text: 'The review opens when the rental is finished.' }, rental] };
    return { title: `How was ${v.request.title}?`, blocks: [
      { t: 'p', text: 'A short review helps the next renter. It takes a minute.' },
      { t: 'form', id: 'review', submit: { act: 'review', label: 'Send my review', params: { id } }, fields: [{ id: 'rating', kind: 'select', label: 'Stars', required: true, options: [5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: `${n} of 5` })) }, { id: 'body', kind: 'long', label: 'How was the item and the lister?' }] }
    ] };
  },
  acts: { review: run(reviewRental) }
});
