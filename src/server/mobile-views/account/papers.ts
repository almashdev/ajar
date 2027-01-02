import type { Block } from '@almash/kit/native-app/view';
import { sha256 } from '@almash/kit/src/auth/crypto.ts';
import { RULES } from '@almash/kit/src/security/upload.ts';
import { CONSENT_TEXT } from '@almash/kit/src/esign/content.ts';
import { POST as uploadRoute } from '@/app/api/upload/route';
import { DOC_KIND, DOC_KINDS, DOC_STATE, DOC_TONE, hasLine, TERMS_STATE, type EmailLook, type Emails, type ListerDoc, type ProgramTerms } from '@/features/people/words';
import { api } from '@/lib/db/repo';
import { day } from '@/lib/format';
import { emailAsk, emailRemove, emailUse, listerDocWithdraw, signProgramTerms } from '@/server/actions/people';
import { programTerms } from '@/server/program-terms';
import { button, date, download, file, form, me, run, select, text, toggle, upload, view } from './common';

// A member's sign-in addresses, lister documents and program terms in the app (0293): the same database calls as the website.
const h2 = (t: string): Block => ({ t: 'h2', text: t }), p = (t: string): Block => ({ t: 'p', text: t }), quiet = (t: string): Block => ({ t: 'quiet', text: t });
const note = (tone: 'ok' | 'bad' | 'warn' | 'accent', t: string): Block => ({ t: 'note', tone, text: t }), go = (label: string, to: string): Block => ({ t: 'button', label, kind: 'quiet', to });

view({
  route: '/account/emails', auth: 'member',
  get: async (c) => {
    const e = await api<Emails>('emails', { account_id: me(c).id });
    return { title: 'Sign-in addresses', path: '/account/emails', blocks: [
      quiet('Each address here signs you in to this account. We write to the first one.'),
      { t: 'card', blocks: [p(e.main), quiet(`Your main address${e.verified ? '' : ', not confirmed yet'}`)] },
      ...e.others.map((x): Block => ({ t: 'card', blocks: [p(x.email), quiet(`Also signs you in, since ${day(x.added_at)}.${x.removable ? '' : ` You can remove it from ${day(x.remove_from)}.`}`), ...(x.removable ? [button('Remove', 'remove', { email: x.email }, { confirm: `Stop signing in with ${x.email}?` })] : [])] })),
      h2('Change my address, or join two accounts'),
      ...(e.verified ? [quiet('We send a link to the other address. There you choose: sign in with it from now on, keep both, or join its account with this one.'),
        form('ask', 'Send the link', 'ask', [{ id: 'email', kind: 'email', label: 'The other email address', value: '', required: true }, ...(e.has_password ? [{ id: 'password', kind: 'password' as const, label: 'The password of this account', value: '', required: true }] : [])])] : [p(`Confirm ${e.main} first: press the button in the email we sent you.`)])
    ] };
  },
  acts: { ask: run(emailAsk), remove: run(emailRemove) }
});
view({
  route: '/account/link/:token', auth: 'member',
  get: async (c) => {
    const token = c.params.token ?? '', l = await api<EmailLook>('email_look', { account_id: me(c).id, token_hash: sha256(token) });
    const choice = (how: string, label: string, confirm?: string, kind: 'primary' | 'quiet' = 'primary') => button(label, 'use', { token, how }, { kind, ...(confirm ? { confirm } : {}) });
    return { title: 'Your other address', blocks: !l.ok ? [note('bad', `This link does not work here. It lasts an hour, works once, and only while you are signed in to the account that asked for it. You are signed in as ${me(c).email}.`), go('Ask for a new link', '/account/emails')]
      : l.stop ? [note('bad', l.stop), go('Back to my addresses', '/account/emails')]
      : l.other ? [p(`${l.email} has an account of its own, as ${l.other.name}, since ${day(l.other.since)}. It holds ${hasLine(l.other.has)}.`), p(`Join it with this one (${l.main}) and everything is in one place. Both addresses sign you in. The other account closes, and it cannot be undone.`), quiet('The name, phone number and settings of this account stay.'),
        choice('join', 'Join the two accounts', `Join ${l.email} with ${l.main}? It cannot be undone.`), go('Leave them as they are', '/account/emails')]
      : [p(`${l.email} is yours. How do you want to use it?`), choice('main', l.mine ? 'Make it my main address' : 'Sign in with it from now on'), quiet(`We write to it from now on. ${l.main} goes on signing you in. You can remove it after a week.`),
        ...(l.mine ? [] : [choice('second', 'Keep it as a second address', undefined, 'quiet'), quiet(`You can sign in with both. We go on writing to ${l.main}.`)])] };
  },
  acts: { use: run(emailUse) }
});

view({
  route: '/account/lister-documents', auth: 'member',
  get: async (c) => {
    const a = me(c);
    const [docs, t] = await Promise.all([api<ListerDoc[]>('lister_documents', { account_id: a.id }), api<ProgramTerms>('program_terms', { account_id: a.id })]);
    return { title: 'My lister documents', path: '/account/lister-documents', blocks: [
      ...(t.asked || t.signed_at ? [{ t: 'panel', title: 'Program terms', blocks: [p(`${TERMS_STATE[t.state]}${t.signed_at ? ` on ${day(t.signed_at)}` : ''}.`), go(t.asked ? 'Read and sign' : 'Open them', '/account/lister-terms')] } as Block] : []),
      ...(a.lister_status === 'none' ? [p('Documents are for listers. Set up your lister profile first.'), go('Set up my lister profile', '/become-a-lister')] : [h2('Send a document'),
        quiet('A receipt or a registration shows that an item is yours. Insurance helps with a costly item. Our team looks at each one and answers you. Renters never see them.'),
        form('add', 'Send it', 'add', [select('doc', 'What the document is', DOC_KINDS, 'ownership', true), date('until', 'Last day it is good for (when it has one)'), text('note', 'Which item it is about (optional)'),
          { id: 'file', kind: 'file', label: 'The document', accept: '*/*', maxBytes: RULES.document.maxBytes, required: true }])]),
      h2('What you sent'),
      ...(docs.length ? docs.map((d): Block => ({ t: 'card', blocks: [{ t: 'h3', text: DOC_KIND[d.kind]! }, { t: 'badges', items: [{ text: DOC_STATE[d.status]!, tone: DOC_TONE[d.status] as 'ok' | 'warn' | 'bad' }] }, quiet(`Sent ${day(d.sent_at)}.${d.expires_on ? ` ${d.status === 'expired' ? 'Ran out on' : 'Good until'} ${day(d.expires_on)}.` : ''}${d.note ? ` ${d.note}` : ''}`),
        ...(d.reason ? [note('bad', d.reason)] : []), ...(d.file ? [download('Open the file', `/account/lister-documents/file?id=${d.id}`, `document.${d.type === 'application/pdf' ? 'pdf' : d.type === 'image/png' ? 'png' : 'jpg'}`)] : []),
        ...(['sent', 'returned'].includes(d.status) ? [button('Take it back', 'withdraw', { id: d.id }, { confirm: 'Take this document back? The file is deleted.' })] : [])] })) : [quiet('Nothing yet.')])
    ] };
  },
  acts: { add: upload(uploadRoute, (c) => ({ kind: 'listerdoc', doc: String(c.body.doc ?? ''), until: String(c.body.until ?? ''), note: String(c.body.note ?? '') }), 'Sent. We answer by email.'), withdraw: run(listerDocWithdraw), file }
});
view({
  route: '/account/lister-terms', auth: 'member',
  get: async (c) => {
    const { terms: t, text: x } = await programTerms(me(c).id);
    return { title: 'Program terms', path: '/account/lister-terms', blocks: [
      ...(t.signed_at ? [note(t.state === 'signed' ? 'ok' : 'accent', `You signed version ${t.signed_version} on ${day(t.signed_at)}.`), ...(t.document_id ? [download('Download your copy', `/account/documents/${t.document_id}`, 'ajar-program-terms.pdf')] : [])] : []),
      ...(x ? [p(t.state === 'again' ? `The terms changed on ${day(t.published_at)}. Please read the new ones and sign again.` : 'These are the terms between you and Ajar when you rent out your items.'),
        ...x.blocks.map((b): Block => (b.t === 'title' ? h2(b.text) : b.t === 'h' ? { t: 'h3', text: b.text } : p(b.t === 'li' ? `• ${b.text}` : b.text))),
        form('sign', 'Sign the terms', 'sign', [text('signed_name', 'Type your full name to sign', '', true, `As it is on your account: ${x.signer}.`), toggle('consent', CONSENT_TEXT, false)], { content_sha256: x.sha })] : t.signed_at ? [] : [p('There is nothing to sign.')])
    ] };
  },
  acts: { sign: run(signProgramTerms), file }
});
