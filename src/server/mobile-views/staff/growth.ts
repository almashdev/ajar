import 'server-only';
import type { Block } from '@almash/kit/native-app/view';
import { SOCIAL_EMPTY, SOCIAL_INTRO, STATE_WORDS, ACTION_WORDS, channelName, dayName, formatName, monthName, planSummary, postActions, type SocialPlan } from '@almash/kit/social';
import { asStaff, requireStaff } from '@/server/staff';
import { lensStaff } from '@/server/lens';
import { learn, LEARN } from '@/features/learn/server';
import { learnQuiz, learnSeen } from '@/features/learn/actions';
import { pageToDoc } from '@/features/mobile/page-reader';
import { gscMode } from '@/integrations/gsc';
import { appUrl } from '@/lib/env';
import { when } from '@/lib/format';
import { formData, gone, type Ctx } from '../registry';
import { rolesOf } from './menu';
import { button, card, chips, dos, form, h2, image, kv, link, list, long, may, note, p, page, q, quiet, req, select, text, to, viaRedirect } from './kit';

// ---- Search Console. Connecting goes through Google's own consent screen, on the website.
interface G { status: string; account_email: string | null; last_sync_at: string | null; last_error: string | null; window_start: string | null; window_end: string | null; clicks: number; impressions: number; ctr: number | null; position: number | null; sitemap_at: string | null; pages: Array<{ path: string; clicks: number; impressions: number; ctr: number | null; position: number | null }>; queries: Array<{ query: string; clicks: number; impressions: number }>; coverage: Record<string, number> }
const pct = (n: number | null) => (n === null ? '' : `${(Number(n) * 100).toFixed(1)}%`);
page({
  route: '/staff/search-console', roles: ['admin', 'marketing'],
  get: async (c) => {
    const g = await asStaff<G>('staff_read', 'search_console');
    if (g.status === 'not_connected') return { title: 'Search Console', blocks: [p('Not connected yet. Once connected, the site reads search figures once a day and submits the sitemap by itself.'), note('accent', `An Admin connects it on the website${gscMode() === 'fake' ? ' (test mode)' : ''}.`)] };
    return { title: 'Search Console', blocks: [quiet(`${g.account_email ? `Connected as ${g.account_email}. ` : ''}${g.last_sync_at ? `Last read ${when(g.last_sync_at)}, for ${g.window_start} to ${g.window_end}.` : 'Waiting for the first sync.'}${g.sitemap_at ? ` Sitemap submitted ${when(g.sitemap_at)}.` : ''}`),
      ...(g.last_error ? [note('bad', g.last_error)] : []),
      { t: 'stats', items: [{ label: 'Clicks', value: String(g.clicks) }, { label: 'Times shown', value: String(g.impressions) }, { label: 'Click rate', value: pct(g.ctr) }, { label: 'Average position', value: g.position === null ? '' : Number(g.position).toFixed(1) }] },
      h2('Pages'), { t: 'table', head: ['Page', 'Clicks', 'Shown', 'Rate', 'Position'], right: [1, 2, 3, 4], rows: g.pages.map((x) => [x.path, String(x.clicks), String(x.impressions), pct(x.ctr), x.position === null ? '' : Number(x.position).toFixed(1)]) },
      h2('Searches'), { t: 'table', head: ['Search', 'Clicks', 'Shown'], right: [1, 2], rows: g.queries.map((x) => [x.query, String(x.clicks), String(x.impressions)]) },
      h2('Index coverage'), p(Object.entries(g.coverage).map(([k, n]) => `${k}: ${n}`).join(' · ') || 'No pages inspected yet.'),
      ...(may(c, 'admin') ? [button('Disconnect Search Console', 'gsc_disconnect', {}, { confirm: 'Disconnect Search Console?', danger: true })] : [])] };
  },
  acts: dos('gsc_disconnect')
});

// ---- social plan
page({
  route: '/staff/social', roles: ['admin', 'marketing'],
  get: async (c) => {
    const month = /^\d{4}-\d{2}-\d{2}$/.test(q(c, 'month')) ? q(c, 'month') : '';
    const v = await asStaff<SocialPlan>('staff_read', 'social', month ? { month } : {});
    const one = v.rows.find((r) => r.id === q(c, 'id', 40));
    if (one) {
      const acts = postActions(one.status);
      return { title: `${dayName(one.day)} at ${one.time}`, blocks: [quiet(`${channelName(one.channel)} · ${formatName(one.format)} · ${one.pillar} · ${STATE_WORDS[one.status] ?? one.status}${one.by ? ` by ${one.by}` : ''}`),
        ...(acts.includes('save') ? [form('save', 'social_decide', ACTION_WORDS.save, [long('caption', 'Caption', one.caption, req)], { id: one.id, do: 'save' })] : [p(one.caption)]),
        { t: 'code', text: one.caption, copy: true }, ...(one.path ? [quiet(`Link in the post: ${one.path.startsWith('https://') ? one.path : `${appUrl()}${one.path}`}`)] : []), ...(one.posted_url ? [link(`See the ${channelName(one.channel)} post`, one.posted_url)] : []),
        ...acts.filter((a) => a === 'approve' || a === 'regenerate' || a === 'reject').map((a) => button(ACTION_WORDS[a], 'social_decide', { id: one.id, do: a }, { quiet: a !== 'approve' })),
        ...(acts.includes('posted') ? [form('posted', 'social_decide', ACTION_WORDS.posted, [text('url', 'Link to the post (optional)')], { id: one.id, do: 'posted' })] : [])] };
    }
    const drafts = v.rows.filter((r) => r.status === 'draft');
    return { title: `Social plan: ${monthName(v.month)}`, blocks: [quiet(SOCIAL_INTRO), quiet(planSummary(v)),
      ...(v.months.length > 1 ? [chips(v.months.map((m) => [monthName(m), `/staff/social?month=${m}`, m === v.month]))] : []),
      ...(drafts.length > 1 ? [button(`Approve all ${drafts.length} drafts`, 'social_decide', { id: drafts[0]!.id, do: 'approve_all' }, { confirm: `Approve all ${drafts.length} drafts as written?` })] : []),
      list(v.rows.map((r) => ({ id: r.id, title: `${dayName(r.day)} ${r.time} · ${channelName(r.channel)}`, detail: r.caption.slice(0, 120), badge: { text: STATE_WORDS[r.status] ?? r.status }, to: to('/staff/social', { month: v.month, id: r.id }) })), SOCIAL_EMPTY)] };
  },
  acts: dos('social_decide')
});

// ---- visitors and Lens
/** Lens through the website's own staff route (Admin and Marketing; the database checks again). Replays, heat maps and
 *  watching a live visitor draw a copy of the web page, so they stay on the website. */
export async function lensBlocks(): Promise<Block[]> {
  const read = async <T,>(what: string) => { const r = await lensStaff.GET(new Request(`${appUrl()}/api/staff/lens?what=${what}&days=7&limit=30`)); return r.ok ? ((await r.json()) as T) : null; };
  const [o, rec] = await Promise.all([
    read<{ sessions: number; totals: { views: number; rage: number; dead: number; avg_depth: number; recorded: number }; pages: Array<{ path: string; device: string; views: number; rage: number; dead: number; avg_depth: number }>; channels: Array<{ channel: string; group: string; sessions: number }> }>('lens_overview'),
    read<{ rows: Array<{ view: number; at: string; path: string; device: string; seconds: number; depth: number; rage: number; dead: number; channel: string }> }>('lens_recordings')]);
  if (!o) return [];
  return [h2('Lens, last 7 days'), kv([['Visits', o.sessions], ['Page views', o.totals.views], ['Rage clicks', o.totals.rage], ['Dead clicks', o.totals.dead], ['Average depth', `${o.totals.avg_depth}%`], ['Recorded', o.totals.recorded]]),
    list(o.pages.map((x) => ({ id: `${x.path}-${x.device}`, title: x.path, detail: `${x.device} · ${x.views} views · ${x.rage} rage, ${x.dead} dead · depth ${x.avg_depth}%` })), 'No trouble spots.', 'Where people get stuck'),
    list(o.channels.map((x) => ({ id: `${x.channel}-${x.group}`, title: x.channel, detail: x.group, trailing: String(x.sessions) })), 'No visits.', 'Where they came from'),
    list((rec?.rows ?? []).map((x) => ({ id: String(x.view), title: x.path, detail: `${when(x.at)} · ${x.device} · ${x.seconds} s · depth ${x.depth}% · ${x.rage} rage, ${x.dead} dead · ${x.channel}` })), 'No recordings.', 'Recent visits'),
    note('accent', 'Replays, heat maps and watching a live visitor are on the website.')];
}
page({
  route: '/staff/visitors',
  get: async (c) => {
    const rows = await asStaff<Array<{ visitor: string; pages: number; last_at: string; last_path: string; came_from: string | null; kinds: string[]; score: number; level: string }>>('staff_read', 'visitors');
    return { title: 'Visitors, last 24 hours', live: 60, blocks: [quiet('From our own first-party beacon. A visitor is a code that changes every day, never an address.'),
      list(rows.map((v) => ({ id: v.visitor, title: `${v.visitor} · ${v.last_path}`, detail: `${v.pages} pages · ${when(v.last_at)} · ${v.came_from ? new URL(v.came_from).host : 'Direct'} · ${v.kinds.filter((k) => k !== 'page_view').join(', ') || 'Browsing'}`, badge: { text: `${v.level === 'hot' ? 'Hot' : v.level === 'warm' ? 'Warm' : 'Browsing'} ${v.score}`, tone: v.level === 'hot' ? 'warn' as const : v.level === 'warm' ? 'ok' as const : 'accent' as const } })), 'No visits recorded in the last day.'),
      ...(may(c, 'admin', 'marketing') ? await lensBlocks() : [])] };
  }
});

// ---- call helper, rental businesses
page({
  route: '/staff/scripts',
  get: async () => {
    const rows = await asStaff<Array<{ kind: 'situation' | 'faq'; code: string; title: string; body: { steps?: string[]; a?: string } }>>('staff_read', 'scripts');
    return { title: 'Call helper', blocks: [note('accent', 'Answer with your own name only. The line is shared, so wait to hear what the call is about. Trust and Safety takes live rentals; Support takes requests, accounts, listings and payment questions.'),
      h2('Situations'), ...rows.filter((r) => r.kind === 'situation').map((r) => card([{ t: 'h3', text: r.title }, { t: 'bullets', items: r.body.steps ?? [] }])),
      h2('Quick answers'), { t: 'faq', items: rows.filter((r) => r.kind === 'faq').map((r) => ({ q: r.title, a: r.body.a ?? '' })) }] };
  }
});

page({
  route: '/staff/sourcing',
  get: async () => {
    const d = await asStaff<{ notes: Array<{ id: string; kind: string; name: string; email: string; message: string; status: string; created_at: string; business: string; place: string; phone: string | null; claimed: boolean }>; settings: Record<string, unknown>; totals: { businesses: number; hidden: number; claimed: number; items: number; held: number; queued: number; opted_out: number; chasing: number }; regions: Array<{ place: string; last_run_at: string; outcome: string | null; businesses: number }>;
      businesses: Array<{ id: string; name: string; place: string; items: string | null; has_email: boolean; mail: string | null; claimed_at: string | null; opted_out_at: string | null; imported_at: string }>; chase: Array<{ chain_id: string; hop: number; status: string; title: string; created_at: string; due_at: string; request_id: string | null }> }>('staff_read', 'sourcing');
    const t = d.totals, on = (v: unknown) => v === true || v === 'true';
    return { title: 'Rental businesses', blocks: [quiet(`Import from open maps: ${on(d.settings.sourcing_on) ? 'on' : 'off'}. Free account emails: ${on(d.settings.sourced_claim_email_on) ? 'sending' : 'held, nothing is sent'}. An Admin changes both in Settings.`),
      kv([['Businesses', `${t.businesses} (${t.claimed} claimed, ${t.opted_out} removed)`], ['Hidden', t.hidden], ['Kinds of item', t.items], ['Emails held', t.held], ['Emails sent', t.queued], ['Requests being passed on', t.chasing]]),
      h2('Notes about shops'), quiet(d.notes.length ? 'Check who is asking before you act: call the shop on the phone number of its own website. Nothing here emails the shop.' : 'No note yet. "Is this your business?" on a shop page sends one here.'),
      ...d.notes.map((n) => card([p(`${n.business}: ${n.kind === 'claim' ? 'says it is their business' : n.kind === 'remove' ? 'asks us to remove it' : 'says something is wrong'}`), quiet(`${n.name}, ${n.email} · ${n.place}${n.phone ? ` · shop phone ${n.phone}` : ''} · ${when(n.created_at)} · ${n.status}`), n.message ? quiet(n.message) : null,
        ...(n.status === 'open' || (n.status === 'linked' && !n.claimed) ? [n.kind === 'claim' && !n.claimed ? button(n.status === 'linked' ? 'Make a new claim link' : 'Make a claim link', 'shop_note_do', { id: n.id, do: 'link' }) : null, button('Take the shop off', 'shop_note_do', { id: n.id, do: 'remove' }, { danger: true, confirm: `Take ${n.business} off Ajar? The imports will not bring it back.` }), button('Close the note', 'shop_note_do', { id: n.id, do: 'done' }, { quiet: true })] : [])])),
      list(d.chase.map((x) => ({ id: `${x.chain_id}-${x.hop}`, title: x.title, detail: `Asked ${when(x.created_at)} · step ${x.hop + 1} · ${x.status}${x.status === 'waiting' ? ` · next ${when(x.due_at)}` : ''}`, to: x.request_id ? `/staff/requests/${x.request_id}` : undefined })), 'No request is waiting.', 'Lead chase'),
      list(d.regions.map((r) => ({ id: r.place, title: r.place, detail: `${when(r.last_run_at)} · ${r.outcome ?? ''}`, trailing: String(r.businesses) })), 'No area imported yet.', 'Imported areas'),
      list(d.businesses.map((b) => ({ id: b.id, title: b.name, detail: `${b.place} · ${b.items ?? ''} · email ${b.has_email ? b.mail ?? 'held' : 'none'} · ${b.opted_out_at ? 'Removed' : b.claimed_at ? 'Claimed' : 'Unclaimed'} · ${when(b.imported_at)}` })), 'No business yet.', 'Businesses')] };
  },
  acts: dos('shop_note_do')
});

// ---- guide and academy (kit learn, every staff member for themselves)
page({
  route: '/staff/guide',
  get: async (c) => {
    const guides = await learn.guides(c.staff!.id);
    const g = guides.find((x) => x.portal === q(c, 'portal', 40)) ?? (guides.length === 1 ? guides[0] : undefined);
    if (!g) return { title: 'Guide', blocks: [list(guides.map((x) => ({ id: x.portal, title: x.title, detail: x.blurb, to: `/staff/guide?portal=${x.portal}` })), 'No guide yet.')] };
    const s = g.sections.find((x) => x.slug === q(c, 'section'));
    if (s) return { title: s.title, blocks: pageToDoc(`<main>${s.html}</main>`, appUrl(), c.path).blocks };
    return { title: g.title, blocks: [quiet(g.blurb), list(g.sections.map((x) => ({ id: x.slug, title: x.title, detail: x.blurb, to: to('/staff/guide', { portal: g.portal, section: x.slug }) }))), ...(guides.length > 1 ? [link('All guides', '/staff/guide?portal=none')] : [])] };
  }
});

page({
  route: '/staff/academy',
  get: async (c) => {
    const h = await learn.home(c.staff!.id);
    return { title: 'Academy', blocks: [quiet(`Pass mark ${h.pass_bps / 100}%.${h.gate ? ' The rest of the portal opens when your path is passed.' : ''}`),
      ...h.paths.map((x) => list(x.sections.map((s) => ({ id: `${x.code}-${s.slug}`, title: s.title, detail: `${s.lessons} lessons, ${s.questions} questions · ${s.blurb}`, to: `/staff/academy/${s.slug}`, badge: { text: s.best_bps === null ? s.status.replace(/_/g, ' ') : `${s.status.replace(/_/g, ' ')} ${s.best_bps / 100}%`, tone: s.status === 'passed' ? 'ok' as const : 'accent' as const } })), 'Nothing in this path yet.', `${x.title}${x.mine ? ' (yours)' : ''}`)),
      ...(may(c, 'admin') ? [link('Academy setup', LEARN.setup)] : [])] };
  }
});

const slug = (c: Ctx) => (/^[a-z0-9][a-z0-9-]{1,60}$/.test(c.params.slug ?? '') ? c.params.slug! : gone());
page({
  route: '/staff/academy/:slug',
  get: async (c) => {
    await requireStaff(LEARN.academy);
    const s = await learn.section(c.staff!.id, slug(c));
    const blocks: Block[] = [quiet(s.blurb)];
    for (const l of s.lessons) {
      blocks.push(h2(l.title));
      for (const scene of l.scenes) {
        blocks.push(p(scene.caption));
        if (scene.points?.length) blocks.push({ t: 'bullets', items: scene.points });
        if (scene.image) blocks.push(image(`${appUrl()}${scene.image.src}`, scene.image.alt));
        const v = scene.visual;
        if (v) blocks.push({ t: 'h3', text: v.heading }, v.kind === 'flow' ? { t: 'steps', items: v.steps.map((x) => ({ title: x.label })) } : v.kind === 'dodont' ? { t: 'table', head: ['Do', 'Do not'], rows: v.pairs.map((x) => [x.do, x.dont]) } : v.kind === 'icons' ? { t: 'bullets', items: v.items.map((x) => x.text) } : image(`${appUrl()}${v.src}`, v.alt),
          ...(v.kind === 'pic' && v.pins?.length ? [{ t: 'bullets', items: v.pins.map((x) => `${x.n}. ${x.label}`) } as Block] : []));
      }
      blocks.push(l.seen ? { t: 'badges', items: [{ text: 'Read', tone: 'ok' }] } : button('Mark as read', 'seen', { lesson: l.id }, { quiet: true }));
    }
    if (s.last) blocks.push(note(s.last.passed ? 'ok' : 'warn', `Last try: ${s.last.correct} of ${s.last.total} (${s.last.score_bps / 100}%). ${s.last.passed ? 'Passed.' : `The pass mark is ${s.pass_bps / 100}%.`}`), ...s.last.results.filter((r) => !r.right && r.explain).map((r) => quiet(`${s.questions.find((x) => x.id === r.id)?.prompt ?? ''} ${r.explain}`)));
    if (s.questions.length) blocks.push(h2('Quiz'), form('quiz', 'quiz', 'Send my answers', s.questions.map((x, i) => select(`q${i}`, `${i + 1}. ${x.prompt}`, [['', 'Choose'], ...x.options.map((o, j): [string, string] => [String(j), o])], '', req)), { total: s.questions.length }));
    return { title: s.title, blocks };
  },
  acts: {
    seen: (c) => viaRedirect(() => learnSeen(formData({ slug: slug(c), lesson: c.body.lesson }))),
    quiz: (c) => viaRedirect(() => learnQuiz(formData({ ...c.body, slug: slug(c) })))
  }
});
