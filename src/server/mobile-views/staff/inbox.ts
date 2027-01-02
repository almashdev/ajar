import 'server-only';
import type { ActResult, Block } from '@almash/kit/native-app/view';
import { CHANNEL_WORD, INBOX_EMPTY, INBOX_TABS, answerSubject, inboxAction, newestShown, waitFor, wayFirst, type HistoryRow, type InboxList, type InboxTab, type InboxThread } from '@almash/kit/inbox';
import { inboxDeps } from '@/server/inbox';
import { when } from '@/lib/format';
import { refuse, type Ctx } from '../registry';
import { button, chips, form, link, list, long, may, note, page, q, quiet, req, select, text, to } from './kit';

// The inbox in the app (0289): the website's own reads and actions (kit inbox). The database decides what the person sees and may do.
const KEY = /^[\w:-]{1,120}$/;
const ask = async <T>(c: Ctx, body: Record<string, unknown>): Promise<T> => {
  const r = await inboxAction(inboxDeps(c.staff!), body);
  return r.ok === false ? refuse('refused', String(r.error), 422) : r.data as T;
};
const act = (body: (c: Ctx) => Record<string, unknown> | Promise<Record<string, unknown>>) => async (c: Ctx): Promise<ActResult> => {
  const r = await ask<{ c?: string } | undefined>(c, await body(c));
  // linking changes the address of the conversation
  return r?.c && r.c !== c.body.c ? { to: to('/staff/inbox', { c: r.c }) } : { reload: true };
};

/** can_take, can_done: who may answer it (0289) */
type Thread = InboxThread & { can_take?: boolean; can_done?: boolean };
async function thread(c: Ctx, key: string) {
  const t = await ask<Thread>(c, { action: 'read', what: 'thread', c: key }), at = { c: t.c }, by = wayFirst(t), mail = t.ways.find((w) => w.channel === 'email');
  return { title: t.name ?? 'Visitor', live: 15, blocks: [
    quiet([t.waits ? `Waits ${waitFor(t.since)}` : 'Nobody waits', t.with && `with ${t.with}`].filter(Boolean).join(' · ')),
    ...(t.card?.url ? [link('Open the account', t.card.url)] : t.lead && c.staff!.role !== 'trust_safety' ? [link('Open the lead', `/staff/leads/${t.lead}`)] : []),
    ...(t.card?.records?.length ? [list(t.card.records.map((r) => ({ id: r.label, title: r.label, detail: r.status ?? '', to: r.url ?? undefined })))] : []),
    ...(t.guess && t.can_link ? [note('warn', `Is this ${t.guess.label ?? 'the same person'}?`), button('Yes, link', 'link', { ...at, to: t.guess.key }), button('Not them', 'unlink', at, { quiet: true })] : []),
    list(t.lines.map((l, i) => ({ id: String(i), title: l.body ?? '', detail: [l.note ? 'Only staff' : l.sent ? l.who ?? 'Us' : 'Them', CHANNEL_WORD[l.channel], when(l.at), l.state].filter(Boolean).join(' · ') })), 'No messages yet.'),
    ...(by ? [form('answer', 'answer', 'Send', [...(t.ways.length > 1 ? [select('by', 'Answer by', t.ways.map((w): [string, string] => [w.channel, CHANNEL_WORD[w.channel]]), by.channel)] : []),
      ...(mail ? [text('subject', t.ways.length > 1 ? 'Subject, for an email' : `Subject of the email to ${mail.to}`, answerSubject(t.lines, 'Your message to Ajar'))] : []), long('body', 'Your answer', '', req)], { ...at, way: by.channel, to: mail?.to ?? '' })] : []),
    ...(t.can_take ? [t.mine ? button('Give back', 'release', at, { quiet: true }) : button(t.with ? `Take from ${t.with}` : 'Take it', 'take', at, { quiet: true })] : []),
    ...(t.waits && t.can_done ? [button('No answer needed', 'done', { ...at, at: newestShown(t.lines) ?? '' }, { quiet: true })] : [])
  ] as Block[] };
}
page({
  route: '/staff/inbox',
  get: async (c) => {
    const key = q(c, 'c', 120), person = q(c, 'person', 40);
    if (KEY.test(key)) return thread(c, key);
    if (KEY.test(person)) {
      const h = await ask<{ rows: HistoryRow[] }>(c, { action: 'read', what: 'history', person });
      return { title: 'History', blocks: [list(h.rows.map((r, i) => ({ id: String(i), title: [r.title, r.detail].filter(Boolean).join(': '), detail: [when(r.at), r.channel && CHANNEL_WORD[r.channel], r.kind === 'message' && (r.sent ? 'from us' : 'from them')].filter(Boolean).join(' · '), to: r.url })), 'Nothing yet.')] };
    }
    const tab = (INBOX_TABS.find(([k]) => k === q(c, 'tab'))?.[0] ?? 'waiting') as InboxTab, find = q(c, 'q');
    const l = await ask<InboxList>(c, { action: 'read', what: 'list', tab, q: find }), n: Partial<Record<InboxTab, number>> = l.counts;
    return { title: 'Inbox', live: 30, search: true, blocks: [
      ...(find ? [] : [chips(INBOX_TABS.filter(([k]) => k !== 'link' || n.link || tab === k).map(([k, w]) => [`${w}${n[k] ? ` ${n[k]}` : ''}`, to('/staff/inbox', { tab: k }), k === tab]))]),
      list(l.rows.map((r) => ({ id: r.c, title: r.name ?? 'Visitor', detail: [`${r.ours ? 'You: ' : ''}${r.words}`, r.channels.map((x) => CHANNEL_WORD[x]).join(', '), r.at && when(r.at), r.guess && `May be ${r.guess}`, r.with].filter(Boolean).join(' · '), to: to('/staff/inbox', { c: r.c }), ...(r.waits ? { badge: { text: `Waits ${waitFor(r.since)}`, tone: 'warn' as const } } : {}) })), find ? 'No conversation has that.' : INBOX_EMPTY[tab]),
      ...(l.more ? [quiet('The first 50. Search for the others.')] : []),
      ...(tab === 'aside' && !find && may(c, 'admin', 'support') ? [link('Was a customer set aside by mistake?', '/staff/leads?view=aside')] : [])] };
  },
  acts: {
    ...Object.fromEntries((['link', 'unlink', 'take', 'release', 'done'] as const).map((d) => [d, act((c) => ({ action: 'do', do: d, c: c.body.c, to: d === 'link' ? c.body.to : undefined, at: d === 'done' ? c.body.at : undefined }))])),
    answer: act(async (c) => {
      const by = String(c.body.by || c.body.way), t = await ask<InboxThread>(c, { action: 'read', what: 'thread', c: c.body.c }), way = t.ways.find((w) => w.channel === by);
      if (!way) return refuse('refused', 'This conversation cannot be answered that way.', 422);
      // the address they saw when they started to write: another one is refused
      return way.channel === 'email' ? { action: 'email', id: way.id, to: c.body.to, subject: c.body.subject, body: c.body.body } : { action: 'do', do: 'reply', c: t.c, channel: way.channel, id: way.id, body: c.body.body };
    })
  }
});
