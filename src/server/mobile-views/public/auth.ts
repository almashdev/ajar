import type { Block, Field, ViewDoc } from '@almash/kit/native-app/view';
import { safeNext } from '@almash/kit/src/security/safe-next.ts';
import { api } from '@/lib/db/repo';
import { dayRange, money, plural } from '@/lib/format';
import { boot } from '@/server/site';
import { withinLimit } from '@/server/account';
import { becomeLister, confirmEmail, createAccount, sendLink, signIn, signInByLink, updatePassword } from '@/server/actions/auth';
import { answerByToken, reviewRental } from '@/server/actions/request';
import { claimWords, DOC_MAX, PASSWORD_MIN, STEP_TITLE, stepLine } from '@almash/kit/claim';
import { claimAgain, claimDoc, claimEnter, claimSave, claimStart, claimStop } from '@/server/actions/claim';
import { claimSteps, claimView } from '@/server/claim';
import { removeBusiness, removePhotos } from '@/server/actions/sourcing';
import { readShops } from '@/server/shops';
import { whereOf } from '@/features/shops/match';
import { PHOTOS_OFF } from '@/features/sourcing/words';
import type { ListerField } from '@/features/account/ListerForm';
import { caught, done, formData, gone, refuse, run, view, type Ctx } from '../registry';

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
      caught({ t: 'form', id: 'create', submit: { act: 'create', label: 'Create my account', params: { next, ref: /^[A-Za-z0-9]{8}$/.test(c.query.get('ref') ?? '') ? c.query.get('ref')! : '' } }, fields: [
        { id: 'name', kind: 'text', label: 'Your name', required: true, hint: 'The other side sees your first name only.' }, email,
        { id: 'password', kind: 'password', label: 'Password (at least 10 characters)', required: true }] }, 'signup'),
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
  get: async (c) => ({ title: 'Choose a new password', blocks: [
    { t: 'form', id: 'update', submit: { act: 'save', label: 'Save and sign in', params: { token: c.query.get('token') ?? '' } }, fields: [{ id: 'password', kind: 'password', label: 'New password (at least 10 characters)', required: true }] }
  ] }),
  acts: { save: run(updatePassword) }
});

view({
  route: '/verify-email', auth: 'public',
  get: async (c) => ({ title: 'Confirm your email', blocks: [
    ...(c.member ? [{ t: 'quiet' as const, text: 'Press the button and your email address is confirmed.' }] : [
      { t: 'quiet' as const, text: 'Sign in with the password you chose, then confirm. Everything you entered stays.' },
      { t: 'button' as const, label: 'Sign in and confirm', kind: 'primary' as const, to: withNext('/sign-in', `/verify-email?token=${encodeURIComponent(c.query.get('token') ?? '')}`) },
      { t: 'quiet' as const, text: 'No password? Confirm without it and choose a new one. The account then starts fresh: the phone number, bank account and other details entered before are taken out.' }]),
    { t: 'button', label: 'Confirm my email', kind: c.member ? 'primary' : 'quiet', act: { act: 'confirm', label: 'Confirm my email', params: { token: c.query.get('token') ?? '' } } },
    { t: 'button', label: 'Open my account', kind: 'quiet', to: '/account' }, { t: 'button', label: 'Browse rentals', kind: 'quiet', to: '/rent' }
  ] }),
  acts: { confirm: async (c) => { const r = await confirmEmail(formData(c.body)); return { ...done(r), reload: false }; } }
});

view({
  route: '/sign-in/link', auth: 'public',
  get: async (c) => ({ title: 'Sign in', blocks: [
    { t: 'quiet', text: 'Press the button to finish signing in on this phone.' },
    { t: 'button', label: 'Sign me in', kind: 'primary', act: { act: 'use', label: 'Sign me in', params: { token: c.query.get('token') ?? '' } } },
    { t: 'button', label: 'Ask for a new link', kind: 'quiet', to: '/sign-in' }
  ] }),
  acts: { use: run(signInByLink) }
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

// "Claim this business" (REQ-112): the same steps as the website. The secret of the steps is in the address of the screen, for one day.
const W = claimWords('Ajar');
view({
  route: '/claim', auth: 'public',
  get: async (c) => {
    const slug = c.query.get('shop') ?? '', key = c.query.get('k') ?? '', s = (await readShops()).shops.find((x) => x.slug === slug);
    if (!s) return gone();
    if (s.joined) return { title: `${s.name} is on Ajar`, blocks: [{ t: 'p', text: 'This shop has an owner on Ajar. Is it yours? Sign in, or write to us if you think this is wrong.' }, { t: 'button', label: 'Sign in', to: withNext('/sign-in', '/account/leads') }, { t: 'button', label: 'Contact the team', kind: 'quiet', to: '/contact' }] };
    if (key) return { title: W.startTitle(s.name), blocks: [{ t: 'note', tone: 'ok', text: W.answer }, { t: 'h2', text: W.docTitle }, { t: 'p', text: W.docLead },
      { t: 'form', id: 'claim-doc', submit: { act: 'doc', label: W.docSend, params: { key } }, fields: [{ id: 'doc', kind: 'file', label: W.doc, accept: '*/*', maxBytes: DOC_MAX, required: true }] }] };
    return { title: W.startTitle(s.name), path: `/claim?shop=${slug}`, blocks: [{ t: 'quiet', text: whereOf(s) }, { t: 'p', text: W.startLead },
      { t: 'form', id: 'claim-start', submit: { act: 'start', label: W.send, params: { slug } }, fields: [{ id: 'email', kind: 'email', label: W.email, hint: W.emailHint, required: true }, { id: 'name', kind: 'text', label: W.name, required: true }] }] };
  },
  acts: {
    start: async (c) => { const r = await claimStart(formData(c.body)); return done(r.ok ? { ok: true, go: `/claim?shop=${encodeURIComponent(String(c.body.slug ?? ''))}&k=${r.key}` } : r); },
    doc: async (c) => ({ ...done(await claimDoc(formData(c.body))), reload: false })
  }
});
view({
  route: '/claim/setup', auth: 'public',
  get: async (c) => {
    const session = c.query.get('s') ?? '', s = await claimSteps(session);
    if (!s) return { title: 'These steps are closed', blocks: [{ t: 'p', text: 'Open the link in our email again: what you filled in is saved. If the account is open already, sign in.' }, { t: 'button', label: 'Sign in', to: withNext('/sign-in', '/account/leads') }] };
    const at = c.query.get('edit') ? 'details' : s.step, d = s.details, params = { session, step: at };
    const fields: Field[] = at === 'details' ? [{ id: 'name', kind: 'text', label: W.yourName, value: d.name ?? '', required: true }, { id: 'business', kind: 'text', label: W.businessName, value: d.business ?? s.business, required: true }, { id: 'phone', kind: 'text', label: W.phone, value: d.phone ?? '' }, { id: 'about', kind: 'long', label: W.about, value: d.about ?? '' }]
      : at === 'password' ? [{ id: 'password', kind: 'password', label: `${W.password} (at least ${PASSWORD_MIN} characters)`, required: true }]
      : [{ id: 'agree', kind: 'switch', label: W.agree }, { id: 'signed', kind: 'text', label: W.sign, required: true }];
    return { title: s.business, blocks: [{ t: 'quiet', text: `${stepLine(s, at)}. ${STEP_TITLE[at]}. ${W.signInWith} ${s.email}.` },
      ...(at === 'terms' ? s.terms.body.split('\n\n').map((text): Block => ({ t: 'p', text })) : []),
      { t: 'form', id: `claim-${at}`, submit: { act: 'save', label: at === 'terms' ? W.finish : W.next, params: at === 'terms' ? { ...params, sha256: s.terms.sha256 } : params }, fields },
      ...(at === 'details' ? [] : [{ t: 'button', label: W.back, kind: 'quiet', to: `/claim/setup?s=${session}&edit=1` } as Block]), { t: 'quiet', text: W.saved }] };
  },
  acts: { save: run(claimSave) }
});
view({
  route: '/claim/:token', auth: 'public',
  get: async (c) => {
    const token = c.params.token ?? '', done = c.query.get('done');
    if (done === 'removed') return { title: 'Done', blocks: [{ t: 'p', text: 'The business is removed from Ajar and we will not write again.' }] };
    if (done === 'stays') return { title: 'Done', blocks: [{ t: 'p', text: 'We will not send this address another invitation. The business has an Ajar account, so it stays.' }, { t: 'button', label: 'Sign in to take its items down', to: withNext('/sign-in', '/account') }] };
    if (done === 'photos') return { title: 'Done', blocks: [{ t: 'p', text: PHOTOS_OFF }] };
    if (c.query.get('stop')) return { title: W.stop, blocks: [{ t: 'p', text: 'Press the button and we stop writing to you about this business.' }, { t: 'button', label: 'Stop these emails', act: { act: 'stop', label: 'Stop these emails', params: { token } } }] };
    const plain = !c.query.get('remove') && !c.query.get('do'), v = await claimView(token);
    if (plain && v?.state === 'done') return { title: W.doneTitle, blocks: [{ t: 'p', text: `${v.business} has its account on Ajar.` }, { t: 'button', label: 'Sign in to open it', to: withNext('/sign-in', '/account/leads') }] };
    if (plain && v?.state === 'again') return { title: v.business, blocks: [{ t: 'p', text: W.againLead(v.mail) }, { t: 'button', label: W.again, act: { act: 'again', label: W.again, params: { token } } }] };
    const b = await api<{ business: string; place: string; items: string[]; stock: number; can_claim: boolean; photos: boolean } | null>('source_claim_peek', { token });
    if (b?.can_claim) await api('source_claim_seen', { token }).catch(() => null); // a person opened it: the app has no link scanners
    if (!b) return { title: 'This link is no longer active', blocks: [{ t: 'p', text: 'The link was already used, has expired, or the business was removed.' }, { t: 'button', label: 'Sign in to see your leads', to: withNext('/sign-in', '/account/leads') }, { t: 'button', label: 'Contact the team', kind: 'quiet', to: '/contact' }] };
    const remove = { act: 'remove', label: 'Remove my business from Ajar', kind: 'danger' as const, confirm: `We take ${b.business} and its items off Ajar and never email it again.`, params: { token } };
    return { title: `${b.business} on Ajar`, blocks: [
      { t: 'p', text: `Renters in ${b.place} can ask for your items. The account and the leads are free.` },
      { t: 'p', text: `What renters see: ${b.items.join(', ')}. ${b.stock ? `We make a draft listing from each of the ${b.stock} items on your website. Only you see the drafts: check them, add photos and publish the ones you want.` : 'Add prices and photos after you sign in.'}` },
      ...(b.can_claim && v?.state === 'open' ? [{ t: 'p', text: W.openLead } as const, { t: 'button', label: v.started ? W.goOn : W.open, kind: 'primary', act: { act: 'claim', label: v.started ? W.goOn : W.open, params: { token } } } as const] : []),
      ...(b.photos ? [{ t: 'p', text: 'The photos on your page are loaded from your own website.' } as const, { t: 'button', label: 'Remove my photos', kind: 'quiet', act: { act: 'photos', label: 'Remove my photos', confirm: `We take the photos of ${b.business} off Ajar at once and never show them again. The business stays.`, params: { token } } } as const] : []),
      { t: 'button', label: remove.label, kind: 'quiet', act: remove }
    ] };
  },
  acts: { claim: run(claimEnter), again: run(claimAgain), stop: run(claimStop), photos: run(removePhotos), remove: run(removeBusiness) }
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
