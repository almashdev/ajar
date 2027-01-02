import type { Block, Item } from '@almash/kit/native-app/view';
import type { ProgramTerms } from '@/features/people/words';
import { api } from '@/lib/db/repo';
import { STATUS_WORDS, REVIEW_WORDS, day, dayRange, endSentence, money, when, perDay } from '@/lib/format';
import { boot } from '@/server/site';
import { resendVerify, saveProfile, signOut } from '@/server/actions/auth';
import { accountDeletion } from '@/server/actions/push';
import { birthdaySet, notifySave, termsAck } from '@/server/actions/prefs';
import { memberBlock, privacyAsk, privacyWithdraw } from '@/server/actions/trust';
import { owedOn, stillToPay } from '@/server/owed';
import { owedBlocks } from '@almash/kit/payments/owed';
import { button, download, file, form, long, me, run, select, text, toggle, view } from './common';

export const tone = (s: string) => (['published', 'confirmed', 'accepted'].includes(s) ? 'ok' as const : ['declined', 'rejected', 'cancelled', 'expired'].includes(s) ? 'bad' as const : 'warn' as const);
export const status = (s: string) => ({ text: STATUS_WORDS[s] ?? s, tone: tone(s) });
interface Req { id: string; number: string; status: string; start_date: string; end_date: string; subtotal_cents: number; currency: string; title: string; other_first: string }
const requests = (title: string, rows: Req[], empty: string): Block => ({ t: 'list', title, empty, items: rows.map((r) => ({ id: r.id, title: r.title, detail: `${r.number}, ${r.other_first}, ${dayRange(r.start_date, r.end_date)}, ${money(r.subtotal_cents, r.currency)}`, badge: status(r.status), to: `/account/requests/${r.id}` })) });
const links = (rows: Array<[string, string]>): Item[] => rows.map(([title, to]) => ({ id: to, title, to }));

view({
  route: '/account', auth: 'member',
  get: async (c) => {
    const a = me(c);
    const [home, upd, saves, terms, checks, owed, program] = await Promise.all([
      api<{ listings: Array<{ id: string; title: string; status: string; category_id: string | null; price_day_cents: number; review_reason: string | null }>; received: Req[]; sent: Req[] }>('account_home', { account_id: a.id }),
      api<{ unread: number }>('updates', { account_id: a.id, limit: 1 }), api<Record<string, number>>('saved_counts', { account_id: a.id }),
      api<{ notice: { id: number; title: string; summary: string; url: string } | null }>('terms_pending', { account_id: a.id }).catch(() => ({ notice: null })),
      api<{ checks: Array<{ code: string; level: string; title: string; body: string; fix_url: string; fix_label: string }> }>('data_checks', { account_id: a.id }).catch(() => ({ checks: [] })), stillToPay(a.id),
      a.lister_status === 'approved' ? api<ProgramTerms>('program_terms', { account_id: a.id }) : null]);
    const lister = a.lister_status === 'approved';
    const blocks: Block[] = owedBlocks(owed, owedOn('/account'));
    for (const d of checks.checks) blocks.push({ t: 'panel', tone: d.level === 'block' ? 'bad' : 'warn', title: d.title, blocks: [{ t: 'p', text: d.body }, { t: 'button', label: d.fix_label, to: d.fix_url, kind: 'quiet' }] });
    if (terms.notice) blocks.push({ t: 'panel', title: terms.notice.title, blocks: [{ t: 'p', text: terms.notice.summary }, { t: 'button', label: 'Read the changes', kind: 'quiet', to: terms.notice.url }, button('Got it', 'terms', { id: terms.notice.id }, { kind: 'primary' })] });
    if (program?.asked) blocks.push({ t: 'panel', title: program.state === 'again' ? 'The program terms changed' : 'Sign the program terms', blocks: [{ t: 'p', text: 'The terms between you and Ajar for renting out your items.' }, { t: 'button', label: 'Read and sign', kind: 'primary', to: '/account/lister-terms' }] });
    if (!a.verified) blocks.push({ t: 'note', tone: 'warn', text: 'Confirm your email to publish listings. Check your inbox for the email from Ajar.' }, button('Send the email again', 'verify'));
    if (a.lister_status === 'pending') blocks.push({ t: 'note', tone: 'accent', text: 'Our team is reviewing your lister profile. Listings go live once it is approved.' });
    if (a.lister_status === 'rejected') blocks.push({ t: 'note', tone: 'bad', text: 'Your lister profile was not approved. Contact the team if you think this is a mistake.' });
    blocks.push(
      { t: 'chips', items: [{ label: upd.unread ? `Updates (${upd.unread})` : 'Updates', to: '/account/updates' }, { label: 'Leads', to: '/account/leads' }, { label: 'Saved', to: '/account/saved' }, { label: 'Orders', to: '/account/orders' }, { label: 'Cart', to: '/account/cart' }] },
      { t: 'h2', text: 'My listings' }, { t: 'button', label: 'List an item', kind: 'primary', to: '/account/listings/new' },
      { t: 'list', empty: 'Nothing listed yet. Your first listing takes a few minutes.', items: home.listings.map((l) => ({ id: l.id, title: l.title || 'Untitled draft', to: `/account/listings/${l.id}`, badge: status(l.status),
        detail: [l.price_day_cents ? perDay(l.price_day_cents, l.category_id) : '', saves[l.id] ? `Saved by ${saves[l.id]} ${saves[l.id] === 1 ? 'renter' : 'renters'}` : '', l.status === 'review' && l.review_reason ? REVIEW_WORDS[l.review_reason] ?? '' : '', l.status === 'rejected' ? l.review_reason ?? '' : ''].filter(Boolean).join('. ') })) },
      requests('Requests for my items', home.received, 'No requests yet. They arrive here and by email.'),
      requests('My rent requests', home.sent, 'You have not asked to rent anything yet.'),
      { t: 'list', title: 'Renting out', items: links([['My calendar', '/account/calendar'], ['My payouts', '/account/payouts'], ['My earnings', '/account/earnings'], ['Add many items', '/account/listings/import'], ['Rental history', '/account/history'], ...(a.lister_status === 'none' ? [] : [['My documents', '/account/lister-documents']] as Array<[string, string]>),
        ...(lister ? [['Promote my listings', '/account/promote'], ['My store', '/account/store'], ['My plan', '/account/plan'], ['My shop page', '/account/shop'], ['My checklists', '/account/checklists'], ['List from the catalog', '/account/catalog'], ['My pricing', '/account/pricing'], ['My shipping', '/account/shipping'], ['Item labels', '/account/labels'], ['Scan a label', '/account/scan']] as Array<[string, string]> : []),
        [a.lister_status === 'none' ? 'Set up my lister profile' : 'My lister profile', '/become-a-lister']]) },
      { t: 'list', title: 'My account', items: links([['My profile', '/account/profile'], ['Sign-in addresses', '/account/emails'], ['My ID', '/account/id'], ['Wallet', '/account/wallet'], ['Gift cards', '/account/gift-cards'], ['My discounts', '/account/discounts'], ['Quotes', '/account/quotes'], ['Wanted near you', '/account/wanted'], ['Business account', '/account/company'], ['Notifications', '/account/notifications'], ['My privacy and deleting my account', '/account/privacy']]) },
      button('Sign out', 'out'));
    return { title: `Hi ${a.first}`, path: '/account', blocks };
  },
  acts: { verify: run(resendVerify), terms: run(termsAck), out: run(signOut) }
});

view({
  route: '/account/updates', auth: 'member',
  get: async (c) => {
    const u = await api<{ rows: Array<{ id: string; title: string; body: string | null; url: string | null; at: string; new: boolean }> }>('updates', { account_id: me(c).id, limit: 50, mark_read: true });
    return { title: 'Updates', path: '/account/updates', blocks: [
      { t: 'quiet', text: 'Everything we emailed you about your rentals, listings and payments.' },
      { t: 'list', empty: 'No updates yet. They appear here as soon as something happens on your account.', items: u.rows.map((x) => ({ id: x.id, title: x.title, detail: `${endSentence(when(x.at))}${x.body ? ` ${x.body}` : ''}`, ...(x.new ? { badge: { text: 'New', tone: 'accent' as const } } : {}), ...(x.url ? { to: x.url } : {}) })) }
    ] };
  }
});

interface Pref { code: string; label: string; help: string; locked: boolean; email: boolean; push: boolean; text: boolean }
view({
  route: '/account/notifications', auth: 'member',
  get: async (c) => {
    const v = await api<{ frequency: string; quiet_on: boolean; quiet_from: string; quiet_until: string; has_phone: boolean; types: Pref[] }>('notify_prefs', { account_id: me(c).id });
    return { title: 'Notifications', path: '/account/notifications', blocks: [
      { t: 'quiet', text: 'Choose how we reach you. Every notice also shows under Updates, whatever you choose here.' },
      { t: 'list', title: 'Always on', items: v.types.filter((t) => t.locked).map((t) => ({ id: t.code, title: t.label, detail: t.help })) },
      form('notify', 'Save my choices', 'save', [...v.types.filter((t) => !t.locked).flatMap((t) => (['email', 'push', 'text'] as const).map((ch) => toggle(`${t.code}_${ch}`, `${t.label}: ${ch === 'push' ? 'phone alert' : ch}`, t[ch]))),
        select('frequency', 'How often', [['instant', 'At once'], ['daily', 'One email a day'], ['weekly', 'One email a week']], v.frequency),
        toggle('quiet_on', 'Quiet hours: hold emails and phone alerts (Toronto time)', v.quiet_on), text('quiet_from', 'Quiet from (24 hour, like 22:00)', v.quiet_from), text('quiet_until', 'Quiet until', v.quiet_until)],
        { codes: v.types.filter((t) => !t.locked).map((t) => t.code).join(',') }),
      ...(v.has_phone ? [] : [{ t: 'button', label: 'Add a mobile number for texts', kind: 'quiet', to: '/account/profile' } as Block])
    ] };
  },
  // the web form names each row it showed in a repeated "type" field
  acts: { save: run(notifySave, (fd, c) => { for (const code of String(c.body.codes ?? '').split(',')) if (code) fd.append('type', code); }) }
});

view({
  route: '/account/profile', auth: 'member',
  get: async (c) => {
    const a = me(c);
    const [b, del] = await Promise.all([boot(), api<{ requested_at: string | null; open_rentals: number }>('account_deletion_state', { account_id: a.id })]);
    return { title: 'My profile', path: '/account/profile', blocks: [
      { t: 'kv', rows: [['Email', a.email], ['Confirmed', a.verified ? 'Yes' : 'Not yet']] },
      form('profile', 'Save', 'save', [text('name', 'Name', a.name, true, 'The other side sees your first name only.'), text('phone', 'Mobile number', a.phone, false, 'Only our team sees it.'),
        select('place_id', 'My area', [['', 'Choose an area'], ...b.places.filter((p) => p.gta || p.id === a.place_id).map((p): [string, string] => [p.id, p.name])], a.place_id), long('bio', 'About me', a.bio, false, 'Shown on your listings.'), toggle('marketing_email', 'Email me Ajar news and offers', a.marketing_email)]),
      { t: 'h3', text: 'Birthday credit' }, form('birthday', 'Save my birthday', 'birthday', [{ id: 'month', kind: 'number', label: 'Month (1 to 12)', required: true }, { id: 'day', kind: 'number', label: 'Day', required: true }]),
      { t: 'h3', text: 'Delete my account' },
      ...(del.requested_at ? [{ t: 'note', tone: 'warn', text: `You asked us to delete your account on ${day(del.requested_at)}. We do it within 30 days and email you when it is done.` } as Block, button('Keep my account', 'delete', { do: 'withdraw' })]
        : [{ t: 'p', text: `Your profile, listings, messages and personal details are deleted within 30 days. Records we must keep by law (payments and tax) stay without your personal details.${del.open_rentals > 0 ? ' Your open rentals finish first.' : ''}` } as Block,
          form('delete', 'Ask to delete my account', 'delete', [long('reason', 'Anything we should know (optional)')], {}, 'Ask us to delete your account and personal details?')])
    ] };
  },
  acts: { save: run(saveProfile), birthday: run(birthdaySet), delete: run(accountDeletion) }
});

interface Privacy { id: string; kind: 'export' | 'delete'; status: string; due_at: string; created_at: string; note: string | null; link_live: boolean; link_until: string | null }
const PSTATE: Record<string, string> = { open: 'Being prepared', done: 'Done', declined: 'Declined', withdrawn: 'Withdrawn' };
view({
  route: '/account/privacy', auth: 'member',
  get: async (c) => {
    const [m, blocks] = await Promise.all([api<{ requests: Privacy[]; open_rentals: number }>('privacy_mine', { account_id: me(c).id }), api<Array<{ id: string; first: string; shop: string | null; at: string }>>('member_blocks', { account_id: me(c).id })]);
    const open = (k: string) => m.requests.some((r) => r.kind === k && r.status === 'open');
    const t = c.query.get('t') ?? '';
    return { title: 'My privacy', path: '/account/privacy', blocks: [
      { t: 'rich', parts: [{ text: 'Ask for a copy of everything Ajar holds about you, or for your account to be deleted. We answer within 30 days. Read the ' }, { text: 'privacy policy', to: '/privacy' }, { text: '.' }] },
      { t: 'h2', text: 'A copy of my data' }, open('export') ? { t: 'note', tone: 'accent', text: 'Asked, being prepared.' } : button('Ask for my data', 'ask', { kind: 'export' }),
      { t: 'h2', text: 'Delete my account' },
      { t: 'p', text: `Your profile, listings, messages and personal details are removed. Payment records the law asks us to keep stay, without your name.${m.open_rentals ? ` You have ${m.open_rentals} open ${m.open_rentals === 1 ? 'rental' : 'rentals'}: they finish first.` : ''}` },
      open('delete') ? { t: 'note', tone: 'warn', text: 'Asked. We email you when your account is deleted.' }
        : form('privacy-delete', 'Ask to delete my account', 'ask', [text('note', 'Anything you want us to know (optional)')], { kind: 'delete' }, 'Ask to delete your account? You can withdraw until it is done.'),
      { t: 'h2', text: 'Members I blocked' },
      ...(blocks.length ? blocks.map((x): Block => ({ t: 'card', blocks: [{ t: 'p', text: x.shop ?? x.first }, { t: 'quiet', text: `Since ${day(x.at)}` }, button('Unblock', 'unblock', { undo: x.id })] })) : [{ t: 'quiet', text: 'Nobody. You can block a member on the page of a rent request or a listing.' } as Block]),
      { t: 'h2', text: 'My requests' },
      ...(m.requests.length ? m.requests.map((r): Block => ({ t: 'card', blocks: [
        { t: 'p', text: `${r.kind === 'export' ? 'Copy of my data' : 'Delete my account'}: ${PSTATE[r.status] ?? r.status}` }, { t: 'quiet', text: `Asked ${day(r.created_at)}${r.status === 'open' ? `, due by ${day(r.due_at)}` : ''}` },
        ...(r.status === 'declined' && r.note ? [{ t: 'quiet', text: r.note } as Block] : []),
        ...(r.kind === 'export' && r.link_live && t ? [download('Download my data', `/account/privacy/${r.id}/download.zip?t=${encodeURIComponent(t)}`, 'ajar-my-data.zip'), { t: 'quiet', text: `Works until ${day(String(r.link_until))}.` } as Block] : []),
        ...(r.kind === 'export' && r.link_live && !t ? [{ t: 'quiet', text: 'Use the link in the email we sent you to download it.' } as Block] : []),
        ...(r.status === 'open' ? [button('Withdraw', 'withdraw', { id: r.id })] : [])
      ] })) : [{ t: 'quiet', text: 'No requests yet.' } as Block])
    ] };
  },
  acts: { unblock: run(memberBlock), ask: run(privacyAsk), withdraw: run(privacyWithdraw), file }
});
