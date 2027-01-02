import 'server-only';
import type { Block } from '@almash/kit/native-app/view';
import { asStaff, ROLE_WORDS } from '@/server/staff';
import type { Overview } from '@/features/staff/ui';
import { AREA } from '@/features/staff/areas';
import { dayRange, when } from '@/lib/format';
import { countOf, menuFor, roleOpens } from '@/features/staff/menu';
import { isMine, nowLines } from '@/features/staff/today';
import { plainWords } from '@/features/staff/words';
import { button, chips, dos, h2, link, list, may, page, q, quiet } from './kit';

interface Todo { id: string; title: string; kind: string; priority: number; url: string | null; role: string | null; created_at: string; assignee_id: string | null; assignee: string | null }
const inApp = (url: string | null) => (url && url.startsWith('/') ? url : undefined);
/** A to-do's row, and its one button under it (a task is done, a signal is snoozed). */
const todo = (t: Todo, me: string): Block[] => [list([{ id: t.id, title: t.title, detail: `${when(t.created_at)} · ${t.assignee ?? 'Nobody yet'}`, to: inApp(t.url), ...(t.priority === 1 ? { badge: { text: 'Urgent', tone: 'bad' as const } } : {}) }]),
  ...(t.assignee_id ? [] : [button('Take it', 'todo_assign', { id: t.id, staff_id: me }, { quiet: true })]),
  t.kind === 'task' ? button('Done', 'todo_close', { id: t.id }) : button('Snooze a day', 'todo_snooze', { id: t.id, days: '1' }, { quiet: true })];

page({
  route: '/staff',
  get: async (c) => {
    const [o, todos, t] = await Promise.all([asStaff<Overview>('staff_read', 'overview'), asStaff<Todo[]>('staff_read', 'todos'),
      asStaff<{ notice: { id: number; title: string; summary: string; url: string } | null }>('staff_read', 'terms_pending').catch(() => ({ notice: null }))]);
    const role = c.staff!.role, shut = (href: string) => o.perms?.[AREA[href] ?? ''] === 'none', now = nowLines(role, o, shut), mine = todos.filter((x) => isMine(x, c.staff!)), others = todos.length - mine.length;
    const figures = ([['Live listings', o.listings_live, '/rent'], ['New accounts, 7 days', o.accounts_7d, '/staff/accounts'], ['Visitors, 24 hours', o.visitors_24h, '/staff/visitors']] as Array<[string, number, string]>).filter(([, , href]) => roleOpens(role, href) && !shut(href));
    const n = t.notice;
    return { title: 'Today', live: 60, blocks: [
      quiet(`${c.staff!.name} · ${ROLE_WORDS[c.staff!.role] ?? c.staff!.role}${c.staff!.grace ? ' · sign-in service unreachable' : ''}`),
      ...(n ? [{ t: 'panel', title: n.title, blocks: [quiet(n.summary), link('Read the full text', n.url), button('I have read this', 'terms_ack', { id: n.id })] } as Block] : []),
      list(now.map((l) => ({ id: l.id, title: `${l.n} ${l.label}`, detail: l.hint, to: l.href.replace(/#.*$/, ''), ...(l.urgent ? { badge: { text: 'Now', tone: 'bad' as const } } : {}) })), 'Nothing waits for you. Good work.', 'Needs you now'),
      h2(`Your to-dos${mine.length ? ` (${mine.length})` : ''}`), ...(mine.length ? mine.flatMap((x) => todo(x, c.staff!.id)) : [quiet('No open to-dos.')]),
      ...(others > 0 ? [link(`${others === 1 ? '1 more to-do is' : `${others} more to-dos are`} with the rest of the team`, '/staff/tasks?role=all')] : []),
      list(figures.map(([label, v, href]) => ({ id: label, title: label, trailing: String(v), to: href })), '', 'The business')
    ] };
  },
  acts: dos('todo_close', 'todo_snooze', 'todo_assign', 'terms_ack')
});

// The portal menu: the same pages the website's menu shows this person.
page({
  route: '/staff/menu',
  get: async (c) => {
    const o = await asStaff<Overview>('staff_read', 'overview');
    const groups = menuFor(c.staff!.role, (href) => o.perms?.[AREA[href] ?? ''] === 'none');
    return { title: 'Staff portal', blocks: groups.map((g) => list(g.desks.map((d) => { const n = countOf(d.href, o); return { id: d.href, title: d.label, to: d.href, ...(n > 0 ? { trailing: String(n) } : {}) }; }), '', g.title)) };
  }
});

page({
  route: '/staff/tasks',
  get: async (c) => {
    const everyone = q(c, 'role') === 'all', all = await asStaff<Todo[]>('staff_read', 'todos'), mine = all.filter((t) => isMine(t, c.staff!));
    const groups = [...new Set(all.map((t) => t.role ?? 'any'))];
    return { title: 'Tasks', blocks: [
      chips([[`Mine (${mine.length})`, '/staff/tasks', !everyone], [`Everyone (${all.length})`, '/staff/tasks?role=all', everyone]]),
      ...(!(everyone ? all : mine).length ? [quiet('No open tasks. Good work.')] : !everyone ? mine.flatMap((x) => todo(x, c.staff!.id)) : groups.flatMap((g) => { const rows = all.filter((t) => (t.role ?? 'any') === g); return [h2(`${g === 'any' ? 'Anyone' : ROLE_WORDS[g] ?? g} (${rows.length})`), ...rows.flatMap((x) => todo(x, c.staff!.id))]; }))
    ] };
  },
  acts: dos('todo_close', 'todo_snooze', 'todo_assign')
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
    return { title: 'Messages', live: 60, blocks: [quiet('Conversations between renters and listers on a rent request, newest first. Open one to read it all, call or email the person, and write a note.'),
      list(rows.map((m) => ({ id: m.id, title: `${m.number}: ${m.listing}`, detail: `${plainWords(m.last_from)}: ${m.last_body} · ${m.messages} ${m.messages === 1 ? 'message' : 'messages'} · ${when(m.at)}`, to: `/staff/requests/${m.id}`, ...(m.needs_reply ? { badge: { text: 'Needs a reply', tone: 'warn' as const } } : {}) })), 'No messages yet.')] };
  }
});

page({
  route: '/staff/live',
  get: async () => {
    type R = { id: string; number: string; start_date: string; end_date: string; listing: string; renter: string; lister: string };
    const l = await asStaff<{ out_now: R[]; late: R[]; pickups: R[]; returns_today: R[] }>('staff_read', 'live');
    const part = (title: string, rows: R[], empty: string): Block[] => [h2(`${title} (${rows.length})`), list(rows.map((r) => ({ id: r.id, title: `${r.number}: ${r.listing}`, detail: `${r.renter} from ${r.lister} · ${dayRange(r.start_date, r.end_date)}`, to: `/staff/requests/${r.id}` })), empty)];
    return { title: 'Pickups and returns', live: 60, blocks: [...part('Late', l.late, 'Nothing is late.'), ...part('Pickups today and tomorrow', l.pickups, 'No pickups.'), ...part('Returns due today', l.returns_today, 'No returns due today.'), ...part('Out now', l.out_now, 'Nothing is out.')] };
  }
});

// Admin > Setup: the steps only the owner can do.
page({
  route: '/admin', admin: true,
  get: async () => {
    const steps = await asStaff<Array<{ code: string; title: string; how: string; done_at: string | null }>>('admin_read', 'owner_steps');
    const open = steps.filter((s) => !s.done_at), done = steps.filter((s) => s.done_at);
    return { title: 'Setup', blocks: [quiet(open.length ? 'Steps only the owner can do. The site works without them; each one turns something on.' : 'Every step is done. The site has all it needs.'),
      ...open.map((s): Block => ({ t: 'card', blocks: [{ t: 'h3', text: s.title }, quiet(s.how), button('Mark done', 'owner_step_done', { code: s.code, on: 'true' }, { quiet: true })] })),
      ...(done.length ? [list(done.map((s) => ({ id: s.code, title: s.title, detail: when(s.done_at!) })), '', 'Finished steps')] : [])] };
  },
  acts: dos('owner_step_done')
});
