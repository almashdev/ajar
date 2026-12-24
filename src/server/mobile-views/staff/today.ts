import 'server-only';
import type { Block } from '@almash/kit/native-app/view';
import { asStaff, ROLE_WORDS } from '@/server/staff';
import type { Overview } from '@/features/staff/ui';
import { AREA } from '@/features/staff/areas';
import { dayRange, when } from '@/lib/format';
import { badgeOf, inGroups, menuFor } from './menu';
import { button, chips, dos, h2, link, list, may, page, q, quiet } from './kit';

interface Todo { id: string; title: string; kind: string; priority: number; url: string | null; role: string | null; created_at: string; assignee: string | null }
const inApp = (url: string | null) => (url && url.startsWith('/') ? url : undefined);
/** A to-do's row, and its one button under it (a task is done, a signal is snoozed). */
const todo = (t: Todo): Block[] => [list([{ id: t.id, title: t.title, detail: `${when(t.created_at)} · ${t.assignee ?? 'Unassigned'}`, to: inApp(t.url), ...(t.priority === 1 ? { badge: { text: 'Urgent', tone: 'bad' as const } } : {}) }]),
  t.kind === 'task' ? button('Done', 'todo_close', { id: t.id }) : button('Snooze a day', 'todo_snooze', { id: t.id, days: '1' }, { quiet: true })];

page({
  route: '/staff',
  get: async (c) => {
    const [o, todos, t] = await Promise.all([asStaff<Overview>('staff_read', 'overview'), asStaff<Todo[]>('staff_read', 'todos'),
      asStaff<{ notice: { id: number; title: string; summary: string; url: string } | null }>('staff_read', 'terms_pending').catch(() => ({ notice: null }))]);
    const tiles: Array<[string, number, string]> = [['Requests waiting', o.requests_new, '/staff/requests'], ['Accepted, to confirm', o.requests_accepted, '/staff/requests?status=accepted'], ['Listings to review', o.listings_review, '/staff/listings'],
      ['Lister profiles', o.listers_pending, '/staff/listers'], ['New leads', o.leads_new, '/staff/leads'], ['Unread alerts', o.alerts_unread, '/staff/alerts'], ['New accounts, 7 days', o.accounts_7d, '/staff/accounts'], ['Visitors, 24 hours', o.visitors_24h, '/staff/visitors']];
    const n = t.notice;
    return { title: 'Today', live: 60, blocks: [
      quiet(`${c.staff!.name} · ${ROLE_WORDS[c.staff!.role] ?? c.staff!.role}${c.staff!.grace ? ' · sign-in service unreachable' : ''}`),
      ...(n ? [{ t: 'panel', title: n.title, blocks: [quiet(n.summary), link('Read the full text', n.url), button('I have read this', 'terms_ack', { id: n.id })] } as Block] : []),
      list(tiles.map(([label, v, href]) => ({ id: label, title: label, trailing: String(v), to: href }))),
      list([{ id: 'live-listings', title: 'Live listings', trailing: String(o.listings_live), to: '/rent' }]),
      h2('To-dos'), ...(todos.length ? todos.flatMap(todo) : [quiet('No open to-dos.')])
    ] };
  },
  acts: dos('todo_close', 'todo_snooze', 'terms_ack')
});

// The portal menu: the same pages the website's menu shows this person.
page({
  route: '/staff/menu',
  get: async (c) => {
    const o = await asStaff<Overview>('staff_read', 'overview');
    const items = (admin: boolean) => menuFor(c.staff!.role, admin).filter(([href]) => o.perms?.[AREA[href] ?? ''] !== 'none').map(([href, label]) => ({ id: href, title: label, to: href, ...badgeOf(href, o) }));
    return { title: 'Staff portal', blocks: [...inGroups(items(false)), ...(may(c, 'admin') ? [{ t: 'list' as const, title: 'Admin', items: items(true) }] : [])] };
  }
});

page({
  route: '/staff/tasks',
  get: async (c) => {
    const role = q(c, 'role'), all = await asStaff<Todo[]>('staff_read', 'todos');
    const mine = role === 'all' ? null : ROLE_WORDS[role] ? role : c.staff!.role;
    const open = all.filter((t) => !mine || t.role === mine || t.role === null);
    const groups = [...new Set(open.map((t) => t.role ?? 'any'))];
    return { title: 'Tasks', blocks: [
      quiet('Everything the team has to do, urgent first.'), chips([['My role', '/staff/tasks', role !== 'all'], ['Everyone', '/staff/tasks?role=all', role === 'all']]),
      ...(open.length ? groups.flatMap((g) => [h2(`${g === 'any' ? 'Anyone' : ROLE_WORDS[g] ?? g} (${open.filter((t) => (t.role ?? 'any') === g).length})`), ...open.filter((t) => (t.role ?? 'any') === g).flatMap(todo)]) : [quiet('No open tasks. Good work.')])
    ] };
  },
  acts: dos('todo_close', 'todo_snooze')
});

page({
  route: '/staff/alerts',
  get: async () => {
    const rows = await asStaff<Array<{ id: string; title: string; body: string | null; url: string; created_at: string; read_at: string | null }>>('staff_read', 'alerts');
    const unread = rows.filter((a) => !a.read_at);
    return { title: 'Alerts', live: 60, blocks: [
      ...(unread.length ? [button('Mark all as read', 'alert_read', {}, { quiet: true })] : []),
      list(rows.map((a) => ({ id: a.id, title: a.title, detail: `${a.body ? `${a.body} · ` : ''}${when(a.created_at)}`, to: inApp(a.url), ...(a.read_at ? {} : { badge: { text: 'New', tone: 'accent' as const } }) })), 'No alerts. Quiet is good.')
    ] };
  },
  acts: dos('alert_read')
});

page({
  route: '/staff/activity',
  get: async () => {
    const rows = await asStaff<Array<{ id: number; at: string; summary: string; url: string | null; actor: string | null }>>('staff_read', 'activity');
    return { title: 'Activity', blocks: [list(rows.map((a) => ({ id: String(a.id), title: a.summary, detail: `${when(a.at)} · ${a.actor ?? 'Site'}`, to: inApp(a.url) })))] };
  }
});

page({
  route: '/staff/unanswered',
  get: async () => {
    const KIND = { request: 'Rent request', message: 'Message', lead: 'Lead' } as const;
    const rows = await asStaff<Array<{ kind: keyof typeof KIND; id: string; label: string; since: string; url: string; owner: string | null }>>('staff_read', 'unanswered');
    return { title: 'Unanswered', live: 60, blocks: [quiet('Longest wait first. Answer from the request page; the person is told by email.'),
      list(rows.map((u) => ({ id: `${u.kind}-${u.id}`, title: u.label, detail: `Waiting since ${when(u.since)} · ${u.owner ?? 'Nobody yet'}`, to: inApp(u.url), badge: { text: KIND[u.kind], tone: u.kind === 'lead' ? 'accent' as const : 'warn' as const } })), 'Nobody is waiting. Good work.')] };
  }
});

page({
  route: '/staff/inbox',
  get: async () => {
    const rows = await asStaff<Array<{ id: string; number: string; listing: string; last_from: string; last_body: string; at: string; messages: number; needs_reply: boolean }>>('staff_read', 'inbox');
    return { title: 'Messages', live: 60, blocks: [quiet('Conversations between renters and listers on a rent request, newest first. Open one to reply.'),
      list(rows.map((m) => ({ id: m.id, title: `${m.number}: ${m.listing}`, detail: `${m.last_from}: ${m.last_body} · ${m.messages} ${m.messages === 1 ? 'message' : 'messages'} · ${when(m.at)}`, to: `/staff/requests/${m.id}`, ...(m.needs_reply ? { badge: { text: 'Needs a reply', tone: 'warn' as const } } : {}) })), 'No messages yet.')] };
  }
});

page({
  route: '/staff/live',
  get: async () => {
    type R = { id: string; number: string; start_date: string; end_date: string; listing: string; renter: string; lister: string };
    const l = await asStaff<{ out_now: R[]; late: R[]; pickups: R[]; returns_today: R[] }>('staff_read', 'live');
    const part = (title: string, rows: R[], empty: string): Block[] => [h2(`${title} (${rows.length})`), list(rows.map((r) => ({ id: r.id, title: `${r.number}: ${r.listing}`, detail: `${r.renter} from ${r.lister} · ${dayRange(r.start_date, r.end_date)}`, to: `/staff/requests/${r.id}` })), empty)];
    return { title: 'Live', live: 60, blocks: [...part('Late', l.late, 'Nothing is late.'), ...part('Pickups today and tomorrow', l.pickups, 'No pickups.'), ...part('Returns due today', l.returns_today, 'No returns due today.'), ...part('Out now', l.out_now, 'Nothing is out.')] };
  }
});

// Admin > Setup: the steps only the owner can do.
page({
  route: '/admin', admin: true,
  get: async () => {
    const steps = await asStaff<Array<{ code: string; title: string; how: string; done_at: string | null }>>('admin_read', 'owner_steps');
    return { title: 'Setup', blocks: [quiet('Steps only the owner can do. Everything else is already set with sensible defaults.'),
      ...steps.map((s): Block => ({ t: 'card', blocks: [{ t: 'h3', text: s.title }, quiet(s.how), { t: 'badges', items: [s.done_at ? { text: `Done ${when(s.done_at)}`, tone: 'ok' } : { text: 'Open', tone: 'warn' }] }, button(s.done_at ? 'Reopen' : 'Mark done', 'owner_step_done', { code: s.code, on: s.done_at ? 'false' : 'true' }, { quiet: true })] }))] };
  },
  acts: dos('owner_step_done')
});
