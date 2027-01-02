import { stop } from '@almash/kit/time';
import 'server-only';
import { questionState, type Question, type Review } from '@/features/staff/reviews';
import type { Block } from '@almash/kit/native-app/view';
import { readIssues } from '@almash/kit/data-checks';
import { fillScript, type Board, type BoardRow } from '@almash/kit/steps';
import { BUG_SEVERITY_LABEL, BUG_STATUS_LABEL } from '@almash/kit/src/bug-report/server.ts';
import { asStaff } from '@/server/staff';
import { asideRows } from '@almash/kit/mail-in';
import type { MailRow } from '@almash/kit/mail-in/MailList';
import { emailLead } from '@/server/actions/staff';
import { mailCustomer } from '@/server/actions/mail-aside';
import { kitCall } from '@/server/bug-guide';
import { STATUS_WORDS, day, money, plural, when } from '@/lib/format';
import { gone, refuse, type Ctx } from '../registry';
import { AGAIN, gateTotals, heldLine, HOWS, LOST, lostWord, nextLine, RESULTS, sourceWords, type GateDay } from '@almash/kit/leads';
import { callsOff, type Calls } from '@/features/leads/CallDesk';
import { AGE, CALL_TOPICS, WEEKDAYS, FORM_WORDS, HOW_IN, SORT, WHOSE } from '@/features/leads/names';
import { heatLine, type Heat } from '@/features/leads/heat';
import { EMAIL_STOPPED, LEAD_STATE, sayState } from '@/features/staff/words';
import { STATE_WORD, stateLine, type DocRow, type DocView } from '@almash/kit/sign-docs';
import { SIGN_WORDS } from '@/features/documents/words';
import { signDocs } from '@/server/sign-docs';
import { DOC_STAFF, DOC_STATE, TERMS_STATE, type ListerDoc, type ProgramTerms } from '@/features/people/words';
import { barCall, call, phoneActs, showLine } from './rentals';
import { button, card, chips, dos, download, email, fileUrl, find, form, h2, idOf, image, kv, link, list, long, may, note, p, page, q, quiet, req, select, staffDoIn, text, to, UUID } from './kit';

const LISTER: Record<string, string> = { none: 'not a lister', pending: 'lister, waiting for approval', approved: 'lister, approved', rejected: 'lister, not approved' };

/** The open data checks of one account, each with its answers (a blocking one has to be fixed). */
function issuesOf(raw: unknown, id: string): Block[] {
  return readIssues(raw).map((i) => card([
    { t: 'badges', items: [i.severity === 'blocking' ? { text: 'Must fix', tone: 'bad' } : { text: 'Check', tone: 'warn' }] }, p(`${i.label}. ${i.message}`), quiet(i.fix.replace(/ \(\/[^)]*\)/g, '')),
    i.severity === 'blocking' ? quiet('It cannot be put off.') : button('Remind me later', 'data_check_answer', { id, key: i.key, answer: 'later' }, { quiet: true }),
    i.severity === 'blocking' ? null : form(`correct-${id}-${i.key}`, 'data_check_answer', 'It is correct', [text('reason', 'Why it is correct', '', req)], { id, key: i.key, answer: 'correct' })
  ]));
}
const remind = (id: string): Block => button('Email the member what to fix', 'data_check_remind', { id }, { quiet: true });

// ---- accounts
page({
  route: '/staff/accounts',
  get: async (c) => {
    const rows = await asStaff<Array<{ id: string; name: string; email: string; phone: string | null; lister_status: string; verified: boolean; suspended: boolean; created_at: string }>>('staff_read', 'accounts', { q: q(c, 'q') });
    return { title: 'Accounts', search: true, blocks: [
      list(rows.map((a) => ({ id: a.id, title: a.name, detail: `${a.email}${a.phone ? ` · ${a.phone}` : ''} · ${LISTER[a.lister_status] ?? a.lister_status} · ${a.verified ? 'confirmed' : 'not confirmed'} · ${when(a.created_at)}`, to: `/staff/accounts/${a.id}`, ...(a.suspended ? { badge: { text: 'Suspended', tone: 'bad' as const } } : {}) })), 'No account matches. Search by name, email or phone in +1 form.')] };
  }
});

interface Risk { score: number; age_days: number; fraud_at: string | null; flags: Array<{ code: string; level: number; text: string }>; id: { status: string; valid_until: string | null } | null;
  payments: { paid: number; failed: number; paid_cents: number; refunded_cents: number }; disputes: number; claims: number; cancelled: number; late: number; rating: { count: number; average: number | null }; duplicates: number; timeline: Array<{ at: string; what: string; url?: string }> }
const LEVEL = ['', 'Watch', 'Look now', 'Act'];
interface Acc { id: string; name: string; email: string; phone: string | null; verified: boolean; lister_status: string; lister_type: string | null; lister_answers: Record<string, string>; suspended: boolean; suspended_reason: string | null; person_only: boolean; person_only_why: string | null; email_stopped: string | null; created_at: string; emails: string[]; merged_into: string | null; terms: ProgramTerms | null; documents: ListerDoc[] | null;
  listings: Array<{ id: string; title: string; slug: string | null; status: string }>; requests: Array<{ id: string; number: string; status: string; as: string; created_at: string }> }
page({
  route: '/staff/accounts/:id',
  get: async (c) => {
    const id = idOf(c);
    const [a, risk, dc] = await Promise.all([asStaff<Acc | null>('staff_read', 'account', { id }), asStaff<Risk | null>('staff_read', 'account_risk', { id }).catch(() => null), asStaff<{ issues: unknown }>('staff_read', 'data_checks', { id }).catch(() => ({ issues: [] }))]);
    if (!a) return gone();
    const act = may(c, 'admin', 'trust_safety'), issues = issuesOf(dc.issues, a.id);
    const log = may(c, 'admin') ? await asStaff<Array<{ id: string; staff: string; reason: string; started_at: string; calls: number; mode: string; pages: number }>>('admin_read', 'act_as_log', { account_id: a.id }).catch(() => []) : [];
    return { title: a.name, ...(a.phone ? { bar: [barCall('account', a.id)] } : {}), blocks: [
      ...(issues.length ? [h2('Data checks'), ...issues, remind(a.id)] : []),
      ...(a.merged_into ? [note('accent', 'This account was joined with another one and is closed.'), link('Open the account that goes on', `/staff/accounts/${a.merged_into}`)] : []),
      kv([['Email', `${a.email} (${a.verified ? 'confirmed' : 'not confirmed'})`], ...(a.emails.length ? [['Also signs in with', a.emails.join(', ')] as [string, string]] : []), ...(a.terms?.signed_at || a.terms?.asked ? [['Program terms', TERMS_STATE[a.terms.state]!] as [string, string]] : []), ['Phone', a.phone ?? 'None'], ['Lister', `${LISTER[a.lister_status] ?? a.lister_status}${a.lister_type ? `, ${a.lister_type}` : ''}`], ...Object.entries(a.lister_answers).map(([k, v]): [string, string] => [k.replace(/_/g, ' '), v]), ['Joined', when(a.created_at)], ...(a.suspended ? [['Suspended', a.suspended_reason ?? ''] as [string, string]] : [])]),
      ...(a.email_stopped ? [note('warn', EMAIL_STOPPED[a.email_stopped]!)] : []),
      ...(a.phone ? [call(c, 'account', a.id), ...showLine(a.phone, 'account', a.id)] : []),
      link('History', `/staff/inbox?person=${a.id}`),
      ...(a.documents?.length ? [list(a.documents.map((d) => ({ id: d.id, title: DOC_STAFF[d.kind]!, detail: `${DOC_STATE[d.status]}${d.expires_on ? `, good until ${day(d.expires_on)}` : ''}`, to: `/staff/lister-documents?on=${d.id}` })), '', 'Lister documents')] : []),
      ...(!a.email_stopped && (act || may(c, 'support')) ? [form('email', 'email', 'Send email', [text('subject', 'Subject', 'Your message to Ajar', req), long('body', `Email to ${a.email}`, '', req)], { id })] : []),
      ...(act ? [a.suspended ? button('Lift the suspension', 'account_suspend', { id, on: 'false' }) : form('suspend', 'account_suspend', 'Suspend account', [text('reason', 'Reason', '', req)], { id, on: 'true' }, 'Suspend this account? It is signed out at once.')] : []),
      ...(act || may(c, 'support') ? a.person_only ? [note('warn', `Only a person writes to this customer. ${a.person_only_why ?? ''}`.trim()), button('Let the site write again', 'account_person_only', { id, on: 'false' })]
        : [form('person-only', 'account_person_only', 'Only a person writes to them', [text('reason', 'Why (reminders, news, texts, alerts and agents stop)', '', req)], { id, on: 'true' })] : []),
      ...(risk ? [h2('Risk panel'), quiet(`Score ${risk.score}: Watch 1, Look now 2, Act 3.`), ...(risk.fraud_at ? [note('bad', `Removed as fraud on ${stop(when(risk.fraud_at))}`)] : []),
        risk.flags.length ? { t: 'bullets' as const, items: risk.flags.map((f) => `${LEVEL[f.level]}: ${f.text}`) } : quiet('No warning signs.'),
        kv([['Account age', plural(risk.age_days, 'day')], ['ID', risk.id ? `${risk.id.status}${risk.id.valid_until ? `, good until ${day(risk.id.valid_until)}` : ''}` : 'Not sent'], ['Card payments', `${risk.payments.paid} paid (${money(risk.payments.paid_cents)}), ${risk.payments.failed} failed, ${money(risk.payments.refunded_cents)} refunded`],
          ['Disputes and claims', `${plural(risk.disputes, 'dispute')}, ${plural(risk.claims, 'claim')}`], ['Cancelled by them', risk.cancelled], ['Late returns', risk.late], ['Rated by listers', risk.rating.count ? `${risk.rating.average} of 5 from ${risk.rating.count}` : 'No ratings yet'], ['Copied listings', risk.duplicates]]),
        ...(act && !risk.fraud_at ? [form('fraud', 'account_fraud', 'Remove as fraud', [text('reason', 'Why (kept in the audit log)', '', req)], { id }, 'Remove as fraud? The person is suspended and signed out, every listing comes down and unpaid requests are cancelled.')] : []),
        list(risk.timeline.map((t, i) => ({ id: String(i), title: t.what, detail: when(t.at), to: t.url?.startsWith('/staff') ? t.url : undefined })), 'Nothing yet.', 'Timeline')] : []),
      ...(may(c, 'admin') && !a.suspended ? [quiet('Opening this account as the member, looking at it, and joining it with another one are done on the website.')] : []),
      ...(log.length ? [list(log.map((x) => ({ id: x.id, title: `${x.staff}: ${x.reason}`, detail: `${when(x.started_at)} · ${x.mode === 'view' ? 'looked only' : plural(x.calls, 'change')}` })), '', 'Opened by an Admin')] : []),
      list(a.listings.map((l) => ({ id: l.id, title: l.title || 'Untitled draft', detail: STATUS_WORDS[l.status] ?? l.status, to: l.slug ? `/listing/${l.slug}` : undefined })), 'No listings.', 'Listings'),
      list(a.requests.map((r) => ({ id: r.id, title: r.number, detail: `As ${r.as} · ${STATUS_WORDS[r.status] ?? r.status} · ${when(r.created_at)}`, to: `/staff/requests/${r.id}` })), 'No requests.', 'Rent requests')
    ] };
  },
  acts: { ...dos('account_suspend', 'account_person_only', 'account_fraud', 'data_check_answer', 'data_check_remind'), ...phoneActs,
    email: async (c) => { const r = await emailLead(`inbox:${idOf(c)}`, { subject: String(c.body.subject ?? ''), body: String(c.body.body ?? '') }); return r.ok ? { message: r.message, reload: true } : refuse('refused', r.message, 422); } }
});

// ---- leads
interface Lead { id: string; created_at: string; status: string; source: string; form: string; name: string | null; email: string | null; phone: string | null; message: string | null; owner: string | null; owner_id: string | null; path: string | null; claim_until: string | null; follow_up_at: string | null; last_contact_at: string | null; lost_why: string | null; heat: Heat }
const pairs = (l: ReadonlyArray<readonly [string, string]>) => l.map(([k, w]): [string, string] => [k, w]);
interface Quiet { id: string; name: string | null; email: string; last_contact_at: string }
interface Side { id: string; name: string | null; email: string | null; phone: string | null; source: string; created_at: string }
page({
  route: '/staff/leads',
  get: async (c) => {
    const status = q(c, 'status', 20), mayDash = !may(c, 'trust_safety'), dash = mayDash && q(c, 'view') === 'dashboard', mayAside = may(c, 'admin', 'support'), aside = mayAside && q(c, 'view') === 'aside', calls = mayDash && q(c, 'view') === 'calls';
    const tabs = chips([...[['', 'Open'], ['new', 'New'], ['contacted', 'Contacted'], ['won', 'Won'], ['lost', 'Lost'], ['spam', 'Spam'], ['merged', 'Merged']].map(([k, l]): [string, string, boolean] => [l!, to('/staff/leads', { status: k! }), !dash && !aside && !calls && k === status]), ...(mayDash ? [['Booked calls', '/staff/leads?view=calls', calls] as [string, string, boolean], ['Dashboard', '/staff/leads?view=dashboard', dash] as [string, string, boolean]] : []), ...(mayAside ? [['Set aside', '/staff/leads?view=aside', aside] as [string, string, boolean]] : [])]);
    if (calls) {
      const d = await asStaff<Calls>('staff_read', 'meetings'), sets = may(c, 'admin', 'support');
      return { title: 'Leads', blocks: [tabs, ...(d.on ? [] : [quiet(callsOff)]),
        ...(d.rows.length ? d.rows.map((m) => card([{ t: 'h3', text: when(m.starts_at) }, quiet(`${m.name ?? 'No name'} · ${CALL_TOPICS[m.topic]}${m.owner ? ` · ${m.owner}` : ''}`), m.note ? p(m.note) : null, link('Open the lead', `/staff/leads/${m.lead_id}`), button('Cancel', 'meeting_do', { do: 'cancel', id: m.id }, { confirm: 'Cancel this call? They get an email with a link to choose another time.', danger: true })])) : [quiet('No call is booked.')]),
        h2('When we take calls'), ...(sets ? [quiet('Toronto time, for example 09:00 and 17:00. Leave a day empty when nobody calls.'), form('hours', 'meeting_do', 'Save the hours', WEEKDAYS.flatMap((w, n) => { const h = d.hours.find((x) => x.weekday === n); return [text(`opens_${n}`, `${w}, from`, h?.opens), text(`closes_${n}`, `${w}, to`, h?.closes)]; }), { do: 'hours' })]
          : [quiet(d.hours.map((h) => `${WEEKDAYS[h.weekday]}, ${h.opens} to ${h.closes}`).join('. ') || 'No hours yet. Support sets them.')])] };
    }
    if (aside) {
      const before = q(c, 'before', 40), { rows } = await asStaff<{ rows: MailRow[] }>('staff_read', 'mail_aside', Number.isNaN(Date.parse(before)) ? {} : { before });
      return { title: 'Leads', blocks: [tabs, quiet('Emails that need no answer, newest first.'), ...(rows.length ? [] : [quiet('No email is set aside.')]),
        ...asideRows(rows).map((m) => card([{ t: 'badges', items: [{ text: m.reason }] }, p(m.subject), quiet(`${m.from} · ${when(m.at)}`), m.body ? quiet(m.body.slice(0, 400)) : null, m.button ? button(m.button, 'customer', { id: m.id }) : null])),
        ...(rows.length === 50 ? [link('Older emails', to('/staff/leads', { view: 'aside', before: rows[49]!.at }))] : [])] };
    }
    if (dash) {
      const { rangeOf, RANGES, share, bucketLabel } = await import('@almash/kit/lead-dashboard');
      const d = await asStaff<import('@almash/kit/lead-dashboard').LeadDashboardData>('staff_read', 'lead_dashboard', { range: rangeOf(q(c, 'range')) });
      const t = d.totals, box = gateTotals((await asStaff<{ days: GateDay[] }>('staff_read', 'lead_box')).days);
      return { title: 'Leads', blocks: [tabs, chips(RANGES.map(([k, l]) => [l, `/staff/leads?view=dashboard&range=${k}`, d.range === k])),
        { t: 'stats', items: [['Seen', t.seen], ['Leads', t.captured], ['Followed up', t.followed], ['Rent requests', t.requested], ['Rentals', t.booked]].map(([label, v]) => ({ label: String(label), value: String(v) })) },
        kv([['Rental value', money(t.revenue_cents)], ['Discounts', money(t.discount_cents)], ['Seen to lead', share(t.captured, t.seen)], ['Lead to rental', share(t.booked, t.captured)]]),
        h2('Sources'), { t: 'table', head: ['Source', 'Leads', 'Requests', 'Rentals'], right: [1, 2, 3], rows: d.sources.map((s) => [s.label, String(s.captured), String(s.requested), String(s.booked)]) },
        h2('Over time'), { t: 'bars', items: d.series.map((s) => ({ label: bucketLabel(s.at, d.unit), value: s.captured })) },
        h2('Games'), kv([['Plays', d.games.plays], ['Claims', d.games.claims], ...d.games.by_game.map((g): [string, string] => [g.game ?? 'Game', `${g.plays} plays, ${g.claims} claims, ${g.booked} rentals`])]),
        h2('Phone box, last 30 days'), kv([['Shown', box.shown], ['Gave a number', box.given], ['Skipped', box.skipped], ['Closed', box.closed]])] };
    }
    const f = { source: q(c, 'source', 20), owner: q(c, 'owner', 10), days: q(c, 'days', 3), sort: q(c, 'sort', 5), q: q(c, 'q', 80) }, now = Date.now();
    const [rows, box, dup, silent, offers] = await Promise.all([asStaff<Lead[]>('staff_read', 'leads', { status, ...f }), asStaff<{ waiting: number }>('staff_read', 'lead_box'), asStaff<{ rows: Array<{ keep: Side; other: Side; same: string }> }>('staff_read', 'lead_duplicates').catch(() => ({ rows: [] })), may(c, 'trust_safety') || status ? [] : asStaff<Quiet[]>('staff_read', 'lead_followups'), may(c, 'marketing') ? asStaff<Array<{ id: string; source: string; form: string; about: string | null; by_phone: boolean; created_at: string; until: string | null }>>('staff_read', 'lead_offers') : []]);
    return { title: 'Leads', search: true, blocks: [tabs,
      ...(offers.length ? [h2('Your turn'), ...offers.map((o) => card([p(sourceWords(o, FORM_WORDS)), quiet([o.about || (o.by_phone ? 'They left a phone number.' : 'They left an email address.'), when(o.created_at), o.until && Date.parse(o.until) > now ? `yours to take until ${when(o.until)}` : 'others may take it now too'].join(' · ')), button('Take it', 'lead_take', { id: o.id })]))] : []),
      ...(box.waiting ? [button(`Take the next lead (${box.waiting} waiting)`, 'lead_take', {})] : []),
      // four groups of choices fill a phone's screen: they open when asked for, or while one is chosen, so the list comes first
      f.source || f.owner || f.days || f.sort || q(c, 'filters') ? form('filters', 'filter', 'Show', [select('source', 'How they came in', pairs(HOW_IN), f.source), ...(may(c, 'marketing') ? [] : [select('owner', 'Whose', pairs(WHOSE), f.owner)]), select('days', 'Came in', pairs(AGE), f.days), select('sort', 'Order', pairs(SORT), f.sort)], { status, q: f.q })
        : chips([['Filter and sort', to('/staff/leads', { status, q: f.q, filters: '1' })]]),
      list(rows.map((l) => ({ id: l.id, title: l.name ?? l.phone ?? l.email ?? 'No name', detail: [heatLine(l.heat), sourceWords(l, FORM_WORDS), (l.message ?? l.path ?? '').slice(0, 100), heldLine(l, now), nextLine(l, now), when(l.created_at)].filter(Boolean).join(' · '), to: `/staff/leads/${l.id}`, badge: { text: sayState(LEAD_STATE, l.status) } })), 'No lead fits.'),
      ...(silent.length ? [h2(`Gone quiet (${silent.length})`), quiet('We wrote to them, and they have been quiet for two days or more. Each person is asked once.'), list(silent.map((x) => ({ id: x.id, title: x.name ?? x.email, detail: `${x.email} · last contact ${day(x.last_contact_at)}`, to: `/staff/leads/${x.id}` })), ''),
        button('Ask them all', 'lead_followup_send', { ids: silent.map((x) => x.id).join(',') }, { confirm: `Email ${plural(silent.length, 'person', 'people')}: do you still need help?` })] : []),
      ...(dup.rows.length ? [h2(`Possible duplicates (${dup.rows.length})`), ...dup.rows.map((d) => card([quiet(`Same ${d.same}: ${d.same === 'email' ? d.keep.email : d.keep.phone}`), link(`${d.keep.name ?? 'No name'}, ${day(d.keep.created_at)}`, `/staff/leads/${d.keep.id}`), link(`${d.other.name ?? 'No name'}, ${day(d.other.created_at)}`, `/staff/leads/${d.other.id}`), button('Merge into the first', 'lead_merge', { keep: d.keep.id, other: d.other.id }, { confirm: 'Merge these two leads? The later one is closed as merged.' })]))] : [])] };
  },
  acts: { ...dos('lead_merge', 'lead_take', 'lead_followup_send', 'meeting_do'), customer: async (c) => { const r = await mailCustomer(String(c.body.id ?? '')); return r.ok ? { to: r.url! } : refuse('refused', r.message!, 422); }, filter: find('/staff/leads', ['status', 'q', 'source', 'owner', 'days', 'sort']) }
});

page({
  route: '/staff/leads/:id',
  get: async (c) => {
    const l = await asStaff<(Lead & { next_step: string | null; write_stop: string | null; offered: { names: string; until: string } | null; call: { starts_at: string; topic: string } | null; typed: Array<{ form: string; about: string | null; at: string; sent: boolean }>; notes: Array<{ at: string; body: string; author: string | null }>; staff: Array<{ id: string; name: string }> }) | null>('staff_read', 'lead', { id: idOf(c) });
    if (!l) return gone();
    return { title: l.name ?? l.phone ?? 'Lead', ...(l.phone ? { bar: [barCall('lead', l.id)] } : {}), blocks: [
      kv([['Email', l.email ?? 'None'], ['Phone', l.phone ?? 'None'], ['From', `${sourceWords(l, FORM_WORDS)}${l.path ? ` on ${l.path}` : ''}`], ['Came in', when(l.created_at)], ['Status', `${sayState(LEAD_STATE, l.status)}${l.lost_why ? `: ${lostWord(l.lost_why).toLowerCase()}` : ''}`], ['Owner', heldLine(l)], ...(l.offered ? [['Offered to', `${l.offered.names}, until ${when(l.offered.until)}`] as [string, string]] : []), ...(l.call ? [['Booked call', `${when(l.call.starts_at)}, ${CALL_TOPICS[l.call.topic]?.toLowerCase()}`] as [string, string]] : []), ['Next step', [nextLine(l), l.next_step].filter(Boolean).join('. ') || 'None']]),
      ...(l.message ? [p(l.message)] : []),
      ...(l.email && l.write_stop ? [note('warn', l.write_stop)] : []),
      ...(l.email ? [link('Open in the inbox', `/staff/inbox?c=lead:${l.id}`)] : ['spam', 'merged'].includes(l.status) ? [] : [form('address', 'lead_email_add', 'Save email address', [email('email', 'Their email address', '', req)], { id: l.id })]), ...(l.phone ? [call(c, 'lead', l.id), ...showLine(l.phone, 'lead', l.id)] : []),
      ...(l.owner_id ? [] : [button('Take it', 'lead_take', { id: l.id })]), ...(l.owner_id && l.owner_id === c.staff?.id ? [button('Give it back', 'lead_give_back', { id: l.id }, { quiet: true })] : []),
      ...(['spam', 'merged'].includes(l.status) ? [] : [h2('What came of it?'), form('outcome', 'lead_outcome', 'Save', [select('how', 'How did you contact them?', pairs(HOWS), 'call'), select('result', 'What happened?', pairs(RESULTS), ''), select('again', 'Contact them again', pairs(AGAIN), ''), select('lost_why', 'Why, when it is lost', [['', 'Not lost'], ...pairs(LOST)], ''), long('note', 'Note (optional)')], { id: l.id })]),
      ...(may(c, 'marketing') ? [] : [form('assign', 'lead_assign', 'Assign', [select('staff_id', 'Owner', l.staff.map((s): [string, string] => [s.id, s.name]), l.owner_id ?? l.staff[0]?.id)], { id: l.id })]),
      ...(l.typed.length ? [list(l.typed.map((t, i) => ({ id: `t${i}`, title: sourceWords({ source: t.form.endsWith('_box') ? 'phone_box' : t.sent ? 'website' : 'unfinished_form', form: t.form }, FORM_WORDS), detail: [t.about, when(t.at)].filter(Boolean).join(' · ') })), '', 'Forms and phone box')] : []),
      form('status', 'lead_status', 'Save status', [select('status', 'Status', ['new', 'contacted', 'qualified', 'quoted', 'won', 'lost', 'spam'].map((s): [string, string] => [s, LEAD_STATE[s] ?? s]), l.status), text('next_step', 'Next step', l.next_step)], { id: l.id }),
      list(l.notes.map((n, i) => ({ id: String(i), title: n.body, detail: `${n.author ?? 'Staff'} · ${when(n.at)}` })), 'No notes yet.', 'Notes'),
      form('note', 'lead_note', 'Add note', [long('text', 'Note', '', req)], { id: l.id })
    ] };
  },
  acts: { ...dos('lead_take', 'lead_give_back', 'lead_outcome', 'lead_assign', 'lead_status', 'lead_note', 'lead_email_add'), ...phoneActs }
});

// ---- lister profiles, data checks
page({
  route: '/staff/listers',
  get: async (c) => {
    const status = q(c, 'status') || 'pending';
    const rows = await asStaff<Array<{ id: string; name: string; email: string; phone: string | null; lister_type: string | null; lister_status: string; answers: Record<string, string>; verified: boolean; created_at: string; listings: number }>>('staff_read', 'listers', { status });
    return { title: 'Lister profiles', blocks: [chips([['pending', 'To review'], ['approved', 'Approved'], ['rejected', 'Not approved']].map(([k, l]) => [l!, `/staff/listers?status=${k}`, k === status])),
      ...(rows.length ? rows.map((a) => card([{ t: 'h3', text: a.name }, quiet(`${a.email}${a.phone ? ` · ${a.phone}` : ''} · ${a.verified ? 'confirmed' : 'not confirmed'} · ${a.lister_type ?? ''} · ${plural(a.listings, 'listing')} · ${when(a.created_at)}`),
        kv(Object.entries(a.answers).map(([k, v]): [string, string] => [k.replace(/_/g, ' '), v])), link('Account', `/staff/accounts/${a.id}`),
        a.lister_status !== 'approved' ? button('Approve', 'lister_decide', { id: a.id, approve: 'true' }) : null,
        a.lister_status === 'pending' ? form(`ask-${a.id}`, 'lister_decide', 'Ask for more', [long('note', 'What is missing (they read this)', '', req)], { id: a.id, ask: 'true' }) : null,
        a.lister_status !== 'rejected' ? form(`decline-${a.id}`, 'lister_decide', 'Do not approve', [long('note', 'Why (they read this)', '', req)], { id: a.id, approve: 'false' }, 'Decline this lister? Their live listings are paused and they get an email.') : null])) : [quiet('Nothing here right now.')])] };
  },
  acts: dos('lister_decide')
});

page({
  route: '/staff/data-checks',
  get: async () => {
    const d = await asStaff<{ accounts: Array<{ id: string; name: string; lister_status: string; issues: unknown; reminded_at: string | null }> }>('staff_read', 'data_checks', {});
    return { title: 'Data checks', blocks: [quiet('Accounts of listers and renting members with something to fix, the 50 newest first.'),
      ...(d.accounts.length ? d.accounts.flatMap((a): Block[] => [h2(a.name), quiet(`${a.lister_status !== 'none' ? `Lister ${a.lister_status}. ` : ''}${a.reminded_at ? `Emailed ${stop(when(a.reminded_at))}` : ''}`), link('Account', `/staff/accounts/${a.id}`), ...issuesOf(a.issues, a.id), remind(a.id)]) : [quiet('Every lister and renting member account is in order.')])] };
  },
  acts: dos('data_check_answer', 'data_check_remind')
});

// ---- ID checks
interface Id { id: string; name: string; email: string; status: string; doc_kind: string | null; expires_on: string | null; submitted_at: string | null; reviewed_at: string | null; by: string | null; reason: string | null; valid_until: string | null; front: boolean; selfie: boolean; remove_on: string | null; removed_on: string | null; views: number; viewable: boolean; needed_until: string | null }
const KIND: Record<string, string> = { drivers_licence: 'Driver\'s licence', passport: 'Passport', id_card: 'ID card' };
const STATUS: Record<string, string> = { pending: 'Waiting', approved: 'Approved', rejected: 'Turned down' };
page({
  route: '/staff/id-checks',
  get: async (c) => {
    const d = await asStaff<{ retention_days: number; fixes: Array<{ code: string; label: string }>; rows: Id[] }>('staff_read', 'id_checks');
    const can = may(c, 'admin', 'trust_safety');
    return { title: 'ID checks', blocks: [quiet(`Check that the photo is clear, the ID is valid and the selfie matches. Images are deleted ${d.retention_days} days after the check; each View opens one image for one minute and is logged.`),
      ...(d.rows.length ? d.rows.map((r) => card([{ t: 'h3', text: r.name }, quiet(`${r.email} · ${KIND[r.doc_kind ?? ''] ?? ''}${r.expires_on ? `, expires ${day(r.expires_on)}` : ''} · sent ${day(r.submitted_at)}${r.status === 'pending' && r.needed_until ? `. Needed until ${day(r.needed_until)}${r.expires_on && r.expires_on < r.needed_until ? ': it runs out before that' : ''}` : ''}`),
        p(`${STATUS[r.status] ?? r.status}${r.reviewed_at ? ` ${day(r.reviewed_at)}${r.by ? ` by ${r.by}` : ''}` : ''}${r.reason ? `: ${r.reason}` : ''}${r.valid_until ? `, good until ${day(r.valid_until)}` : ''}. Views: ${r.views}.`),
        !can ? quiet('Images: Trust and Safety only.') : r.removed_on ? quiet(`Images removed on ${day(r.removed_on)}.`) : !r.viewable ? quiet('Images open only during a booked or live rental or an open claim.') : r.front ? button('View', 'id_view', { id: r.id, side: 'front' }, { quiet: true }) : null,
        can && !r.removed_on && r.viewable && r.selfie ? button('View selfie', 'id_view', { id: r.id, side: 'selfie' }, { quiet: true }) : null,
        can && r.status === 'pending' ? button('Approve', 'id_decide', { id: r.id, action: 'approve' }) : null,
        can && r.status === 'pending' ? form(`reject-${r.id}`, 'id_decide', 'Turn down', [select('code', 'What is wrong', [['', 'Choose'], ...d.fixes.map((x): [string, string] => [x.code, x.label]), ['other', 'Something else (write it)']], '', req), text('reason', 'In your words (the renter reads it)', '', { hint: 'Only needed for something else.' })], { id: r.id, action: 'reject' }) : null])) : [quiet('No ID checks yet.')])] };
  },
  // id_view answers with go: /staff/id/<token>, which the view below draws
  acts: dos('id_view', 'id_decide')
});
page({
  route: '/staff/id/:token', roles: ['admin', 'trust_safety'],
  get: async (c) => {
    const token = c.params.token ?? '';
    if (!/^[A-Za-z0-9_-]{16,200}$/.test(token)) return gone();
    return { title: 'ID image', blocks: [image(await fileUrl(c, `/staff/file?${new URLSearchParams({ kind: 'id', token })}`), 'ID image'), quiet('This link works for one minute.'), link('ID checks', '/staff/id-checks')] };
  }
});

// ---- risk, privacy
page({
  route: '/staff/risk',
  get: async () => {
    const rows = await asStaff<Array<{ id: string; name: string; suspended: boolean; score: number; flags: Array<{ code: string; level: number; text: string }> }>>('staff_read', 'risk_queue');
    return { title: 'Risk', blocks: [quiet('People who joined or rented lately, with the most warning signs first.'),
      list(rows.map((r) => ({ id: r.id, title: `${r.name}${r.suspended ? ' (suspended)' : ''}`, detail: r.flags.map((f) => `${LEVEL[f.level] ?? ''}: ${f.text}`).join(' · '), trailing: String(r.score), to: `/staff/accounts/${r.id}` })), 'Nobody has a warning sign right now.')] };
  }
});

page({
  route: '/staff/reviews',
  get: async (c) => {
    const [rows, asks] = await Promise.all([asStaff<Review[]>('staff_read', 'reviews'), asStaff<Question[]>('staff_read', 'questions')]), can = may(c, 'admin', 'trust_safety');
    return { title: 'Reviews', blocks: [quiet('What renters wrote about a rental, newest first. Hide one only when it breaks the rules; a low rating is not a reason.'),
      ...(rows.length ? rows.map((r) => card([{ t: 'h3', text: `${r.rating} of 5: ${r.title}` }, quiet(`${r.renter} about ${r.lister} · ${when(r.at)}${r.status === 'published' ? '' : ` · ${r.status === 'hidden' ? 'hidden' : 'waiting'}`}`), p(r.body || 'No words, stars only.'), r.reply ? quiet(`${r.lister} answered: ${r.reply}`) : null,
        can && r.status !== 'waiting' ? button(r.status === 'hidden' ? 'Show again' : 'Hide', 'review_hide', { id: r.id, hide: r.status === 'hidden' ? 'false' : 'true' }, { quiet: true, confirm: r.status === 'hidden' ? 'Show this review again?' : 'Hide this review from everyone?' }) : null])) : [quiet('No reviews yet.')]),
      h2('Questions on listings'), quiet('What members asked on a listing page. Hide one only when it breaks the rules; the lister cannot bring it back.'),
      ...(asks.length ? asks.map((q) => { const state = questionState(q); return card([{ t: 'h3', text: q.title }, quiet(`${q.asker} asked ${q.lister} · ${when(q.at)}${state ? ` · ${state}` : ''}`), p(q.body), q.answer ? quiet(`${q.lister} answered: ${q.answer}`) : null,
        can && (q.staff_hidden || q.status !== 'hidden') ? button(q.staff_hidden ? 'Show again' : 'Hide', 'question_hide', { id: q.id, hide: q.staff_hidden ? 'false' : 'true' }, { quiet: true, confirm: q.staff_hidden ? 'Show this question again?' : 'Hide this question from everyone?' }) : null]); }) : [quiet('No questions yet.')])] };
  },
  acts: dos('review_hide', 'question_hide')
});

interface R { id: string; kind: 'export' | 'delete'; status: string; due_at: string; created_at: string; done_at: string | null; note: string | null; name: string; email?: string; account_id?: string; days_left?: number }
page({
  route: '/staff/privacy',
  get: async (c) => {
    const d = await asStaff<{ open: R[]; recent: R[] }>('staff_read', 'privacy');
    const can = may(c, 'admin', 'support'), K = { export: 'Copy of their data', delete: 'Delete their account' };
    return { title: 'Privacy requests', blocks: [quiet('Answer each one before its due date.'),
      ...(d.open.length ? d.open.map((r) => card([{ t: 'h3', text: `${r.name}: ${K[r.kind]}` }, quiet(`${r.email ?? ''} · asked ${day(r.created_at)} · due ${day(r.due_at)} (${r.days_left} days)`), link('Account', `/staff/accounts/${r.account_id}`),
        can ? button(r.kind === 'export' ? 'Send the download link' : 'Delete the account now', 'privacy_decide', { id: r.id, do: 'complete' }, r.kind === 'delete' ? { confirm: 'Delete this account? Personal details are removed for good.', danger: true } : {}) : null,
        can ? form(`decline-${r.id}`, 'privacy_decide', 'Decline', [text('reason', 'Reason the member reads', '', req)], { id: r.id, do: 'decline' }) : null])) : [quiet('No open privacy requests.')]),
      list(d.recent.map((r) => ({ id: r.id, title: `${r.name}: ${K[r.kind]}`, detail: `${r.status === 'done' ? 'Done' : r.status === 'declined' ? `Declined: ${r.note ?? ''}` : 'Withdrawn by the member'}${r.done_at ? ` · ${day(r.done_at)}` : ''}` })), 'Nothing answered yet.', 'Recently answered')] };
  },
  acts: dos('privacy_decide')
});

// ---- lister onboarding
type Ob = BoardRow & { place: string; owner: string; first_name: string; owner_page: string };
const WHO = { owner: 'the lister', ops: 'Trust and safety', sales: 'Support', admin: 'an Admin' } as const;
page({
  route: '/staff/onboarding',
  get: async (c) => {
    const b = await asStaff<Omit<Board, 'rows'> & { rows: Ob[]; agent: string | null }>('staff_read', 'lister_board', {});
    const open = b.rows.filter((r) => r.stage), stage = q(c, 'stage');
    const s = b.stages.find((x) => x.code === stage);
    if (s) {
      const rows = open.filter((r) => r.stage === s.code);
      return { title: s.label, blocks: [quiet(`Who acts: ${WHO[s.actor]}. Usually ${s.expected.toLowerCase()}.`),
        ...(rows.length ? rows.map((r) => card([{ t: 'h3', text: r.place }, quiet(`${r.owner}, ${r.days_in_stage} days${r.stalled ? ' (waiting too long)' : ''}${r.nudges ? `, nudged ${r.nudges}, last ${when(r.last_nudge_at)}` : ''}`), p(`Next: ${r.next_action}`), p(`Call script: ${fillScript(s.call_script, { first_name: r.first_name, agent: b.agent ?? '', place: r.place })}`),
          s.actor === 'owner' && may(c, 'admin', 'support') ? button('Send a nudge', 'lister_nudge', { listing_id: r.subject_id }, { quiet: true }) : null,
          may(c, 'admin') ? form(`mark-${r.subject_id}`, 'lister_step_override', 'Mark this step', [select('status', 'Mark it', [['done', 'Done'], ['not_needed', 'Not needed']]), text('note', 'Why (kept with the step)', '', req)], { listing_id: r.subject_id, code: s.code }) : null])) : [quiet('Nobody at this step.')])] };
    }
    return { title: 'Lister onboarding', blocks: [quiet(`Every listing, step by step. A step that waits more than ${b.stall_days} days gives Support a call to make.`),
      list(b.stages.map((x) => ({ id: x.code, title: x.label, detail: `Who acts: ${WHO[x.actor]}`, trailing: String(open.filter((r) => r.stage === x.code).length), to: `/staff/onboarding?stage=${x.code}` }))), quiet(`Live: ${plural(b.rows.length - open.length, 'listing')} with every step done.`)] };
  },
  acts: dos('lister_nudge', 'lister_step_override')
});

// The form itself is a screen of the app, for its pictures (apps/ajar-native/src/screens/BugReport.tsx): only an app from before it asks here.
page({ route: '/staff/bug-reports/new', get: async () => ({ title: 'Report a bug', blocks: [p('This form is in the newest version of the app. On the website, Report a bug is at the top of every team page.')] }) });

// ---- bug reports: an Admin sees every report and sets its status; staff see their own (the database decides)
type Bug = { id: string; number: string; status: keyof typeof BUG_STATUS_LABEL; severity: keyof typeof BUG_SEVERITY_LABEL; page_path: string; happened: string; created_at: string; reporter: { name: string } | null; expected?: string | null; steps?: string | null; context?: Record<string, unknown>; client_logs?: Array<{ at: string; kind: string; msg: string; status?: number }>; screenshots?: Array<{ path: string }>; admin_notes?: string | null; fixed_in?: string | null };
page({
  route: '/staff/bug-reports',
  get: async (c) => {
    const id = q(c, 'id', 40);
    if (id) {
      if (!UUID.test(id)) return gone();
      const b = await kitCall<Bug>('bug_reports_read', { p_by: c.staff!.id, p: { id } }).catch(() => null);
      if (!b) return gone();
      const shots = await Promise.all((b.screenshots ?? []).map(async (_, n) => image(await fileUrl(c, `/staff/file?${new URLSearchParams({ kind: 'bug', id: b.id, n: String(n) })}`), `Picture ${n + 1} of ${b.number}`)));
      return { title: `${b.number}: ${BUG_STATUS_LABEL[b.status]}`, blocks: [quiet(`${BUG_SEVERITY_LABEL[b.severity]}, from ${b.reporter?.name ?? 'staff'}, ${when(b.created_at)}, on ${b.page_path}`), p(b.happened),
        ...(b.expected ? [p(`Expected: ${b.expected}`)] : []), ...(b.steps ? [p(b.steps)] : []), ...shots,
        list((b.client_logs ?? []).map((l, i) => ({ id: String(i), title: l.msg, detail: `${when(l.at)} · ${l.kind}${l.status ? ` ${l.status}` : ''}` })), 'None were recorded.', 'Last errors in the browser'),
        h2('Browser'), { t: 'code', text: JSON.stringify(b.context ?? {}, null, 2), copy: true },
        ...(may(c, 'admin') ? [form('status', 'save', 'Save', [select('status', 'Status', Object.entries(BUG_STATUS_LABEL), b.status), long('note', 'Notes', b.admin_notes), text('fixed_in', 'Fixed in', b.fixed_in)], { id: b.id })] : [])] };
    }
    const r = await kitCall<{ reports: Bug[] }>('bug_reports_read', { p_by: c.staff!.id, p: {} });
    return { title: 'Bug reports', blocks: [{ t: 'button', label: 'Report a bug', kind: 'primary', to: '/staff/bug-reports/new' }, list(r.reports.map((b) => ({ id: b.id, title: `${b.number}: ${b.happened.slice(0, 80)}`, detail: `${BUG_SEVERITY_LABEL[b.severity]} · ${when(b.created_at)}`, badge: { text: BUG_STATUS_LABEL[b.status] }, to: `/staff/bug-reports?id=${b.id}` })), 'No bug reports yet.')] };
  },
  acts: { save: async (c: Ctx) => {
    if (!may(c, 'admin')) return refuse('refused', 'Only an Admin sets a report\'s status.', 403);
    await kitCall('bug_report_update', { p_by: c.staff!.id, p: { id: String(c.body.id), status: String(c.body.status), note: String(c.body.note ?? ''), fixed_in: String(c.body.fixed_in ?? '') } });
    return { message: 'Saved.', reload: true };
  } }
});

// ---- documents to sign. A PDF is prepared on the website; the app follows it, reminds, withdraws and opens the signed copy.
page({
  route: '/staff/documents',
  get: async (c) => {
    const rows = await asStaff<DocRow[]>('staff_read', 'sign_docs', { q: q(c, 'q', 60) });
    return { title: 'Documents to sign', search: true, blocks: [note('accent', 'Upload a PDF and mark its places on the website. Here you follow it until everyone has signed.'),
      list(rows.map((d) => ({ id: d.id, title: d.title, detail: `${d.number}, ${d.signers.map((s) => s.name).join(', ')}. ${stateLine(d, SIGN_WORDS.timeZone)}`, trailing: STATE_WORD[d.state], to: `/staff/documents/${d.id}` })), 'No documents yet.')] };
  }
});
const docAct = (what: string, message: string) => async (c: Ctx) => {
  const r = await signDocs.act(c.staff!, idOf(c), { ...c.body, what });
  return r.ok ? { message: r.lost?.length ? `Saved, but the email to ${r.lost.join(' and ')} did not go out.` : message, reload: true } : refuse('refused', r.message, r.status);
};
page({
  route: '/staff/documents/:id',
  get: async (c) => {
    const d = await asStaff<DocView>('staff_read', 'sign_doc', { id: idOf(c) }).catch(gone), live = ['sent', 'opened', 'part', 'expired'].includes(d.state);
    return { title: d.title, blocks: [
      kv([['Number', d.number], ['State', STATE_WORD[d.state]], ['Last step', stateLine(d, SIGN_WORDS.timeZone)], ...(d.by ? [['Made by', d.by] as [string, string]] : []), ...(d.withdrawn_why ? [['Why withdrawn', d.withdrawn_why] as [string, string]] : [])]),
      ...(d.state === 'draft' ? [note('accent', 'Mark the places and send it on the website.')] : []),
      h2('Who signs'),
      ...d.signers.map((s) => card([{ t: 'h3', text: s.name }, quiet(s.email), p(s.signed_at ? `Signed ${when(s.signed_at)}` : s.ended ? 'The link has ended' : s.opened_at ? `Opened ${when(s.opened_at)}` : d.sent_at ? 'Not opened yet' : 'Not sent yet'),
        live && s.can_remind ? button('Send a reminder', 'remind', { signer: s.id }, { quiet: true }) : null])),
      ...(d.filed ? [button('Open the signed PDF', 'signed')] : d.state === 'signed' ? [quiet('The signed PDF is being made. It takes a few minutes.')] : []),
      ...(live ? [form('withdraw', 'withdraw', 'Withdraw', [text('note', d.any_signed ? 'Why (those who signed read it)' : 'Why', '', d.any_signed ? req : {})], {}, 'Withdraw this document? Its links stop working.')] : [])
    ] };
  },
  acts: { remind: docAct('remind', 'The reminder is on its way.'), withdraw: docAct('withdraw', 'Withdrawn. Its links do not work any more.'), signed: (c) => download(c, `/api/staff/sign-doc/${idOf(c)}?what=signed`, 'signed-document.pdf', 'application/pdf') }
});
