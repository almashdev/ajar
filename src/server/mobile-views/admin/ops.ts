import 'server-only';
import { auditWords, type AuditRow } from '@/features/staff/audit';
import type { ActResult, Block } from '@almash/kit/native-app/view';
import { healSections, type HealStatus } from '@almash/kit/heal';
import { ago, HEALTH_WORDS, replyHealth, type ReplyChannelRow } from '@almash/kit/reply-watch';
import { adminRead, shownKinds, versionLine } from '@almash/kit/investor';
import { parseAdminChange, scenesText } from '@almash/kit/learn';
import { agentState, changeRows, SOURCE_WORDS, STATUS_WORDS } from '@almash/kit/agents';
import { asStaff, ROLE_WORDS } from '@/server/staff';
import { agentOverview } from '@/server/agents';
import { agentsAdmin, agentsStaff } from '@/server/actions/agents';
import { healResolve, healSaveFix, healToggle } from '@/server/actions/heal';
import { investorArchive, investorSaveDocument, investorSaveInvestor, investorSendLink } from '@/server/actions/investor';
import { investorDeps } from '@/server/investor';
import { learn } from '@/features/learn/server';
import { learnSetup } from '@/features/learn/actions';
import { deck } from '@/content/deck';
import { investorNews } from '@/content/investor-news';
import { money, when } from '@/lib/format';
import { formData, refuse, type Ctx } from '../registry';
import { button, card, chips, download, email, form, h2, kv, link, list, long, note, p, page, q, quiet, req, select, text, toggle, viaRedirect, dos } from '../staff/kit';
import { lensBlocks } from '../staff/growth';
import { feedLine, type FeedState } from '@/features/supply/items';
import { fileName } from '../staff/rules';

// Payouts are money: the app shows them; verifying, approving and switching sending stay on the website.
page({
  route: '/admin/payouts', admin: true,
  get: async () => {
    const d = await asStaff<{ banks: Array<{ id: string; holder: string; lister: string | null }>; waiting: Array<{ id: string; lister: string | null; reference: string; amount_cents: number; eligible_at: string; bank_verified: boolean }>; failed: Array<{ id: string; reference: string; amount_cents: number; error: string | null; status: string }>; on: boolean }>('admin_read', 'payout_approvals');
    return { title: 'Payouts', blocks: [note('accent', 'Bank accounts are verified, and payouts approved, released or cancelled, on the website.'), p(d.on ? 'Sending is on: approved payouts are sent through Airwallex.' : 'Sending is off: nothing is sent through Airwallex.'),
      list(d.banks.map((b) => ({ id: b.id, title: b.lister ?? 'Lister', detail: b.holder })), 'None waiting.', 'Bank accounts to verify'),
      list(d.waiting.map((w) => ({ id: w.id, title: `${w.lister ?? 'Lister'}: ${money(w.amount_cents)}`, detail: `${w.reference} · due ${when(w.eligible_at)}${w.bank_verified ? '' : ' · no verified bank account: paid by hand'}` })), 'None waiting.', 'Payouts to approve'),
      ...(d.failed.length ? [list(d.failed.map((f) => ({ id: f.id, title: `${f.reference}: ${money(f.amount_cents)}`, detail: f.error ?? (f.status === 'held' ? 'On hold' : f.status === 'sent' ? 'Not approved in Airwallex' : 'Failed') })), '', 'Payouts that did not go')] : [])] };
  }
});

page({
  route: '/admin/health', admin: true,
  get: async () => {
    const h = await asStaff<{ problems: Array<{ code: string; detail: string; since: string }>; jobs: Array<{ name: string; last_ok_at: string | null; last_fail_at: string | null; fails: number; last_error: string | null; last_did_at: string | null }>; outbox: { queued: number; failed_24h: number; sent_24h: number }; schema: number; addresses: number; maps: { today: number; cap: number }; feeds: FeedState[] }>('admin_read', 'site_health');
    return { title: 'Site health', live: 60, blocks: [...(h.problems.length ? h.problems.map((x) => note('bad', `${x.detail} (since ${when(x.since)})`)) : [note('ok', 'Every check passes.')]),
      list(h.jobs.map((j) => ({ id: j.name, title: j.name.replace(/_/g, ' '), detail: `Last success ${j.last_ok_at ? when(j.last_ok_at) : 'never'} · last did work ${j.last_did_at ? when(j.last_did_at) : 'not yet'}${j.last_fail_at ? ` · last failure ${when(j.last_fail_at)}${j.last_error ? `: ${j.last_error}` : ''}` : ''}`, ...(j.fails ? { badge: { text: `${j.fails} failures`, tone: 'bad' as const } } : {}) })), 'No job has reported yet.', 'Jobs'),
      { t: 'h2', text: 'Lists from other sites' }, { t: 'bullets', items: h.feeds.map((f) => feedLine(f, when)) },
      kv([['Email waiting', h.outbox.queued], ['Sent in a day', h.outbox.sent_24h], ['Failed in a day', h.outbox.failed_24h], ['Database schema', String(h.schema).padStart(4, '0')], ['Addresses loaded', h.addresses], ['Map loads today', `${h.maps.today} of ${h.maps.cap}`]])] };
  }
});

page({
  route: '/admin/self-healing', admin: true,
  get: async () => {
    const s = await asStaff<HealStatus>('admin_read', 'self_healing');
    const { needs, fixing, fixed } = healSections(s);
    const incident = (i: HealStatus['incidents'][number], open: boolean): Block => card([{ t: 'h3', text: `${i.number}: ${i.title}` }, quiet(`${i.status} · seen ${i.seen_count} times, last ${when(i.last_seen)}${i.path ? ` · ${i.path}` : ''}`), ...(i.detail ? [p(i.detail)] : []), ...(i.escalation_reason ? [quiet(i.escalation_reason)] : []), ...(i.resolution_note ? [quiet(i.resolution_note)] : []),
      ...(open ? [form(`resolve-${i.id}`, 'resolve', 'Mark resolved', [text('note', 'What fixed it', '', req)], { incident: i.id }), form(`fix-${i.id}`, 'fix', 'Save as a fix and resolve', [select('action', 'Fix', [['', 'Choose'], ...s.actions.map((a): [string, string] => [a.key, a.label])], '', req)], { incident: i.id })] : [])]);
    return { title: 'Self-healing', blocks: [quiet(s.note), kv([['Open', s.counts.open], ['Need a person', s.counts.escalated], ['Fixed in 7 days', s.counts.healed_7d], ['By a playbook', s.counts.healed_by_playbook_7d]]),
      h2(`Needs you (${needs.length})`), ...needs.map((i) => incident(i, true)), h2(`Being fixed (${fixing.length})`), ...fixing.map((i) => incident(i, true)), h2(`Fixed (${fixed.length})`), ...fixed.slice(0, 20).map((i) => incident(i, false)),
      h2('Fix library'), ...s.playbooks.map((b) => card([{ t: 'h3', text: b.title }, quiet(`${b.action_label} · ${b.successes} worked, ${b.failures} failed${b.disabled_reason ? ` · ${b.disabled_reason}` : ''}`), button(b.enabled ? 'Switch off' : 'Switch on', 'toggle', { id: b.id, enabled: b.enabled ? 'false' : 'true' }, { quiet: true })]))] };
  },
  acts: {
    resolve: (c) => viaRedirect(() => healResolve(formData(c.body))),
    fix: (c) => viaRedirect(() => healSaveFix(formData(c.body))),
    toggle: (c) => viaRedirect(() => healToggle(formData(c.body)))
  }
});

page({
  route: '/admin/reply-channels', admin: true,
  get: async () => {
    const rows = await asStaff<ReplyChannelRow[]>('admin_read', 'reply_channels');
    const now = new Date();
    return { title: 'Reply channels', blocks: [quiet('Every message gets a reply within its window. A late one opens a To do.'),
      ...rows.map((r) => card([{ t: 'h3', text: r.label }, { t: 'badges', items: [{ text: HEALTH_WORDS[replyHealth(r)], tone: replyHealth(r) === 'ok' ? 'ok' : replyHealth(r) === 'late' ? 'bad' : 'warn' }] }, ...(r.missing ? [quiet(r.missing)] : []),
        kv([['Window', `${r.window_minutes} min`], ['Last message', ago(r.last_in, now)], ['Last reply', ago(r.last_reply, now)], ['This week', `${r.code_7d} automatic, ${r.assistant_7d} assistant, ${r.person_7d} person`], ['Waiting too long', r.unanswered]])]))] };
  }
});

// ---- agents (REQ-050): the same page for Admin and staff, through the website's own actions
const agentsPage = (admin: boolean) => page({
  route: admin ? '/admin/agents' : '/staff/agents', admin,
  get: async (c) => {
    const d = await agentOverview(c.staff!.id);
    const on = d.roles.filter((r) => r.enabled), name = (role: string) => d.roles.find((r) => r.role === role)?.label ?? role;
    return { title: 'Agents', live: 30, blocks: [quiet('Each agent works in one staff role. It previews every change first and gives a person anything about money, access or an upset customer.'),
      on.length ? form('ask', 'desk', 'Ask', [select('role', 'Agent', on.map((r): [string, string] => [r.role, r.label])), text('title', 'What should it do', '', req), long('detail', 'Details (optional)')], { action: 'ask' }) : quiet('No agent is switched on.'),
      ...d.roles.map((r) => card([{ t: 'h3', text: r.label }, { t: 'badges', items: [{ text: agentState(r), tone: r.enabled && r.academy.trained ? 'ok' as const : 'warn' as const }] },
        kv([['Done in 7 days', r.done_7d], ['Given to a person', r.handed_back_7d], ['Failed', r.failed_7d], ...(r.waiting === null ? [] : [['Waiting now', r.waiting] as [string, unknown]])]),
        d.admin && (r.enabled || (r.has_key && r.academy.trained)) && button(r.enabled ? 'Switch off' : 'Switch on', 'desk', { action: 'switch', role: r.role, on: r.enabled ? 'false' : 'true' }, { quiet: true }),
        d.admin && form(`note-${r.role}`, 'desk', 'Save', [long('note', 'Extra instructions', r.note)], { action: 'note', role: r.role })])),
      h2(d.admin ? 'What the agents did' : 'Your requests'), ...(d.items.length ? [] : [quiet('Nothing yet.')]),
      ...d.items.slice(0, 30).map((i) => card([{ t: 'h3', text: i.title }, quiet(`${i.number}, ${name(i.role)}, ${SOURCE_WORDS[i.source]}, ${when(i.finished_at ?? i.created_at)}`), p(`${STATUS_WORDS[i.status]}${i.outcome ? `: ${i.outcome}` : ''}`),
        (i.status === 'queued' || i.status === 'running') && button('Cancel', 'desk', { action: 'cancel', id: i.id }, { quiet: true }),
        d.admin && (i.status === 'failed' || i.status === 'handed_back') && button('Run again', 'desk', { action: 'retry', id: i.id }, { quiet: true })])),
      ...(d.admin ? [h2('What the agents changed'), ...(d.did?.length ? changeRows(d).map((c) => card([{ t: 'h3', text: `${c.what}${c.label ? `: ${c.label}` : ''}` }, quiet(c.meta), ...c.lines.map((x) => p(x)), c.end ? quiet(c.end) : null, c.undo && button('Undo', 'desk', { action: 'undo', id: c.id }, { quiet: true, confirm: 'Put back what it was before?' })])) : [quiet('No changes yet.')])] : [])] };
  },
  acts: { desk: (c) => viaRedirect(() => (admin ? agentsAdmin : agentsStaff)(formData(c.body))) }
});
agentsPage(true); agentsPage(false);

page({ route: '/admin/lens', admin: true, get: async () => ({ title: 'Lens', blocks: [quiet('Where people click, where they get stuck and how far they read on the public pages.'), ...(await lensBlocks())] }) });

page({
  route: '/admin/team', admin: true,
  get: async () => {
    const rows = await asStaff<Array<{ id: string; name: string; role: string; active: boolean; owner: boolean; last_active_at: string | null }>>('admin_read', 'staff');
    return { title: 'Team', blocks: [quiet('People and roles are managed in the Almash hub. This list follows it.'),
      list(rows.map((s) => ({ id: s.id, title: s.name, detail: `${ROLE_WORDS[s.role] ?? s.role}${s.owner ? ' (owner)' : ''} · last active ${s.last_active_at ? when(s.last_active_at) : 'never'}`, badge: { text: s.active ? 'Active' : 'Ended', tone: s.active ? 'ok' as const : 'warn' as const } })))] };
  }
});

const AREAS = [['listings', 'Listings'], ['rentals', 'Rentals'], ['payments', 'Payments'], ['users', 'Members and leads'], ['content', 'Content'], ['settings', 'Settings']] as const;
const LEVELS: Array<[string, string]> = [['role', 'Role decides'], ['none', 'No access'], ['read', 'See only'], ['write', 'See and change']];
page({
  route: '/admin/access', admin: true,
  get: async (c) => {
    const rows = await asStaff<Array<{ id: string; name: string; role: string; owner: boolean; perms: Record<string, string> }>>('admin_read', 'permissions');
    const s = rows.find((x) => x.id === q(c, 'id', 40));
    if (s && !s.owner && s.id !== c.staff!.id) return { title: s.name, blocks: AREAS.map(([k, l]) => form(`area-${k}`, 'permission_set', `Set ${l}`, [select('level', l, LEVELS, s.perms[k] ?? 'role')], { staff_id: s.id, area: k })) };
    return { title: 'Team access', blocks: [quiet('Each person starts with what their role allows. You cannot change your own access or the owner\'s.'),
      list(rows.map((x) => ({ id: x.id, title: x.name, detail: `${ROLE_WORDS[x.role] ?? x.role}${x.owner ? ' (owner)' : ''} · ${AREAS.filter(([k]) => x.perms[k]).map(([k, l]) => `${l}: ${LEVELS.find(([v]) => v === x.perms[k])?.[1] ?? x.perms[k]}`).join(', ') || 'Role decides'}`, to: x.owner || x.id === c.staff!.id ? undefined : `/admin/access?id=${x.id}` })))] };
  },
  acts: dos('permission_set')
});

page({
  route: '/admin/audit', admin: true,
  get: async () => {
    const rows = await asStaff<AuditRow[]>('admin_read', 'audit');
    return { title: 'Audit log', blocks: [quiet('Every sensitive change and sign-in. It cannot be edited.'), list(rows.map((a) => { const w = auditWords(a); return { id: String(a.id), title: `${w.who}: ${w.what}`, detail: [when(a.at), w.about].filter(Boolean).join(' · '), ...(w.href ? { to: w.href } : {}) }; }))] };
  }
});

// ---- academy setup: the website's own form parser and action
const setup = (c: Ctx, more: Record<string, unknown> = {}): Promise<ActResult> => {
  const fd = formData({ ...c.body, ...more });
  if (!parseAdminChange(fd)) return Promise.resolve().then(() => refuse('refused', 'That change was not understood.', 422));
  return viaRedirect(() => learnSetup(fd));
};
page({
  route: '/admin/academy', admin: true,
  get: async (c) => {
    const d = await learn.admin(c.staff!.id);
    const s = d.sections.find((x) => x.slug === q(c, 'section'));
    const lesson = s?.lessons.find((x) => x.id === q(c, 'lesson', 40)), qu = s?.questions.find((x) => x.id === q(c, 'question', 40));
    const quiz = (x?: { prompt: string; options: string[]; answer: number; explain: string }) => [text('prompt', 'Question', x?.prompt, req), long('options', 'Answers, one per line', x?.options.join('\n'), req), text('answer', 'Number of the right answer', x ? x.answer + 1 : 1, req), long('explain', 'Why', x?.explain)];
    if (s && lesson) return { title: lesson.title, blocks: [form(`lesson-${lesson.id}`, 'save', 'Save the lesson', [text('title', 'Title', lesson.title, req), long('scenes', 'Scenes: a blank line between them; "- " for points, "Say:" for what is read aloud', scenesText(lesson.scenes), req)], { op: 'lesson', id: lesson.id })] };
    if (s && qu) return { title: 'Question', blocks: [form(`q-${qu.id}`, 'save', 'Save the question', quiz(qu), { op: 'question', id: qu.id }), button('Delete the question', 'save', { op: 'question_delete', id: qu.id }, { confirm: 'Delete this question?', danger: true })] };
    if (s) return { title: s.title, blocks: [form(`s-${s.slug}`, 'save', 'Save the section', [text('title', 'Title', s.title, req), long('blurb', 'Intro', s.blurb)], { op: 'section', slug: s.slug }),
      list(s.lessons.map((x) => ({ id: x.id, title: x.title, to: `/admin/academy?section=${s.slug}&lesson=${x.id}` })), 'No lessons.', 'Lessons'), list(s.questions.map((x) => ({ id: x.id, title: x.prompt, to: `/admin/academy?section=${s.slug}&question=${x.id}` })), 'No questions.', 'Questions'),
      h2('Add a question'), form('add', 'save', 'Add the question', quiz(), { op: 'question_add', slug: s.slug })] };
    return { title: 'Academy setup', blocks: [form('settings', 'settings', 'Save', [text('pass_pct', 'Pass mark, percent', d.settings.pass_bps / 100, req), toggle('gate', 'The portal opens only after the path is passed', d.settings.gate)], { op: 'settings' }),
      list(d.sections.map((x) => ({ id: x.slug, title: x.title, detail: `${x.lessons.length} lessons, ${x.questions.length} questions${x.edited ? ' · edited' : ''}`, to: `/admin/academy?section=${x.slug}` })), 'No sections.', 'Sections'),
      list(d.progress.map((x) => ({ id: x.staff_id, title: x.name, detail: `${ROLE_WORDS[x.role] ?? x.role} · ${x.passed} of ${x.total} passed · ${x.attempts} tries${x.last_at ? ` · ${when(x.last_at)}` : ''}` })), 'Nobody yet.', 'Progress')] };
  },
  acts: { save: (c) => setup(c), settings: (c) => setup(c) }
});

page({
  route: '/admin/deck', admin: true,
  get: async () => ({ title: deck.title, blocks: [...(deck.asOf ? [quiet(`As of ${deck.asOf}`)] : []), ...deck.slides.flatMap((s): Block[] => [h2(s.title),
    ...(s.kind === 'title' ? [p(s.subtitle ?? '')] : s.kind === 'points' ? [{ t: 'bullets' as const, items: s.points }] : s.kind === 'text' ? [p(s.body)] : s.kind === 'figures' ? [{ t: 'stats' as const, items: s.figures.map((f) => ({ label: `${f.label} (${f.source})`, value: f.value })) }]
      : investorNews.slice(0, s.count ?? 4).map((u) => card([{ t: 'h3', text: u.title }, quiet(u.date ?? ''), p(u.summary), { t: 'bullets', items: u.points }]))),
    ...(s.note ? [quiet(s.note)] : [])])] })
});

// ---- investors: the website's own Admin actions (kit investor); the database checks the Admin again
page({
  route: '/admin/investors', admin: true,
  get: async (c) => {
    const d = await adminRead(investorDeps(), c.staff!.id);
    const inv = d.investors.find((x) => x.id === q(c, 'id', 40));
    const kinds = shownKinds(d.library, true);
    const item = kinds.flatMap((k) => k.items).find((x) => x.id === q(c, 'item', 40));
    const upload = (params: Record<string, string>, extra: Parameters<typeof form>[3]): Block => form(params.item ?? 'new-doc', 'document', params.item ? 'Add the version' : 'Add the document', [...extra,
      { id: 'file', kind: 'file', label: 'A PDF under 10 MB', accept: 'application/pdf', maxBytes: 10 * 1024 * 1024 }, text('link_url', 'Or a link to the deck (https://)'), long('note', 'What changed')], params, 'Every active investor is emailed. Add it?');
    if (inv) return { title: inv.name, blocks: [form(`inv-${inv.id}`, 'investor', 'Save', [text('name', 'Name', inv.name, req), email('email', 'Email', inv.email, req), select('status', 'Status', [['active', 'Active'], ['paused', 'Paused'], ['ended', 'Ended']], inv.status), long('note', 'Note', inv.note)], { id: inv.id }),
      button('Send a sign-in link', 'link', { id: inv.id, name: inv.name }, { quiet: true, confirm: `Email ${inv.name} a sign-in link?` })] };
    if (item) return { title: item.title, blocks: [quiet(versionLine(item)), ...(item.history ?? []).map((v) => card([p(`Version ${v.version}, ${when(v.created_at)}${v.uploaded_by ? ` by ${v.uploaded_by}` : ''}${v.note ? `: ${v.note}` : ''}`),
        v.file_kind === 'link' && v.link_url ? link('Open the link', v.link_url) : button('Download the PDF', 'file', { id: v.id, title: item.title }, { quiet: true })])),
      h2('New version'), upload({ item: item.id }, [text('title', 'Title', item.title)]),
      button(item.archived ? 'Show to investors again' : 'Hide from investors', 'archive', { item: item.id, archived: item.archived ? 'false' : 'true' }, { quiet: true })] };
    return { title: 'Investors', blocks: [chips([['Investor deck', '/admin/deck']]),
      list(d.investors.map((x) => ({ id: x.id, title: x.name, detail: `${x.email} · ${x.status}${x.last_seen_at ? ` · seen ${when(x.last_seen_at)}` : ''}`, to: `/admin/investors?id=${x.id}` })), 'No investors yet.', 'Investors'),
      h2('Add an investor'), form('add', 'investor', 'Add and email the link', [text('name', 'Name', '', req), email('email', 'Email', '', req), long('note', 'Note')]),
      ...kinds.map((k) => list(k.items.map((x) => ({ id: x.id, title: x.title, detail: `${versionLine(x)}${x.archived ? ' · hidden' : ''}`, to: `/admin/investors?item=${x.id}` })), 'Nothing here yet.', k.label)),
      h2('Add a document'), upload({}, [text('title', 'Title', '', req), select('kind', 'Section', [...kinds.map((k): [string, string] => [k.key, k.label]), ['_new', 'A new section']]), text('kind_label', 'Name of the new section')])] };
  },
  acts: {
    investor: (c) => viaRedirect(() => investorSaveInvestor(formData(c.body))),
    link: (c) => viaRedirect(() => investorSendLink(formData(c.body))),
    document: (c) => viaRedirect(() => investorSaveDocument(formData(c.body))),
    archive: (c) => viaRedirect(() => investorArchive(formData(c.body))),
    file: (c) => (/^[0-9a-f-]{36}$/.test(String(c.body.id)) ? download(c, `/admin/investors/version/${String(c.body.id)}`, fileName(String(c.body.title ?? 'document'), 'pdf'), 'application/pdf') : Promise.resolve().then(() => refuse('bad_request', 'That file was not found.')))
  }
});
