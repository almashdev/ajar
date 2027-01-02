import 'server-only';
import type { Block, Field } from '@almash/kit/native-app/view';
import { prepareContent } from '@almash/kit/src/esign/content.ts';
import type { EmailRuleRow } from '@almash/kit/src/ui/AdminEmailRules.tsx';
import { esign } from '@/integrations/esign';
import { asStaff } from '@/server/staff';
import { emailRuleSet } from '@/server/actions/heal';
import { TERMS_STATE, type AdminTerms } from '@/features/people/words';
import { day, when } from '@/lib/format';
import { formData, gone, refuse } from '../registry';
import { websiteOnlySetting } from '../staff/rules';
import { button, card, date, dos, form, h2, kv, link, list, long, note, p, page, q, quiet, req, select, staffDoIn, text, to, toggle, yesNo } from '../staff/kit';

// The Admin's configuration pages. auth "admin": the handler refuses every other role, and the door checks again.
const GROUPS: Record<string, string> = { approval: 'Verification and approval', listing: 'Listings', requests: 'Rent requests', fees: 'Fees', leads: 'Leads', seo: 'Search engines', game: 'Prize game', email: 'Email', phone: 'Phone', brand: 'Brand', careers: 'Careers' };
const MODE = { now: 'At once', digest: 'Daily email', off: 'Off' } as const;
page({
  route: '/admin/settings', admin: true,
  get: async (c) => {
    const [rows, rules] = await Promise.all([asStaff<Array<{ key: string; value: unknown; label: string; grp: string }>>('admin_read', 'settings'), asStaff<EmailRuleRow[]>('admin_read', 'email_rules')]);
    const r = rows.find((x) => x.key === q(c, 'key'));
    if (r && websiteOnlySetting(r.key)) return { title: r.label, blocks: [p(typeof r.value === 'boolean' ? (r.value ? 'On' : 'Off') : String(r.value)), note('accent', 'This setting is changed on the website.')] };
    if (r) {
      const f: Field = typeof r.value === 'boolean' ? select('value_json', r.label, [['true', 'On'], ['false', 'Off']], String(r.value)) : typeof r.value === 'number' ? text('value_json', r.label, r.value, req)
        : typeof r.value === 'string' ? text('value', r.label, r.value) : long('value_json', r.label, JSON.stringify(r.value), { required: true, hint: 'Keep the same shape.' });
      return { title: r.label, blocks: [form(`set-${r.key}`, 'setting_set', 'Save', [f], { key: r.key })] };
    }
    const rule = rules.find((x) => x.template === q(c, 'rule'));
    const name = (x: EmailRuleRow) => x.label ?? x.template.replace(/^staff_/, '').replace(/_/g, ' ');
    if (rule && !rule.locked) return { title: name(rule), blocks: [form('rule', 'rule', 'Save', [select('mode', 'How it comes', [['', `Default (${MODE[rule.default]})`], ['now', MODE.now], ['digest', MODE.digest], ['off', MODE.off]], rule.mine ?? '')], { template: rule.template })] };
    const groups = [...new Set(rows.map((x) => x.grp))].sort((a, b) => Object.keys(GROUPS).indexOf(a) - Object.keys(GROUPS).indexOf(b));
    return { title: 'Settings', blocks: [...groups.map((g) => list(rows.filter((x) => x.grp === g).map((x) => ({ id: x.key, title: x.label, detail: typeof x.value === 'boolean' ? (x.value ? 'On' : 'Off') : typeof x.value === 'object' ? JSON.stringify(x.value).slice(0, 80) : String(x.value), to: `/admin/settings?key=${x.key}` })), '', GROUPS[g] ?? g.replace(/^[a-z]/, (x) => x.toUpperCase()).replace(/_/g, " "))),
      list(rules.map((x) => ({ id: x.template, title: name(x), detail: x.locked ? 'Always at once' : x.mine ? MODE[x.mine] : `Default (${MODE[x.default]})`, to: x.locked ? undefined : `/admin/settings?rule=${x.template}` })), 'No staff emails yet.', 'Emails to you')] };
  },
  acts: { setting_set: async (c) => (websiteOnlySetting(String(c.body.key ?? '')) ? refuse('refused', 'That is changed on the website.', 403) : staffDoIn('setting_set', c.body)), rule: async (c) => { await emailRuleSet(formData({ template: c.body.template, mode: c.body.mode })); return { message: 'Saved.', reload: true }; } }
});

interface F { key: string; label: string; help: string | null; kind: string; lister_type: string; state: string; sort: number }
const TYPES: Array<[string, string]> = [['all', 'Everyone'], ['individual', 'People'], ['business', 'Businesses']];
const FK: Record<string, string> = { text: 'One line', textarea: 'Several lines', phone: 'Phone number', categories: 'Categories' };
const nameOf = (of: Array<[string, string]>, k: string) => of.find((x) => x[0] === k)?.[1] ?? k;
const STATES: Array<[string, string]> = [['required', 'Required'], ['optional', 'Optional'], ['hidden', 'Hidden']];
page({
  route: '/admin/lister-fields', admin: true,
  get: async (c) => {
    const rows = await asStaff<F[]>('admin_read', 'lister_fields');
    const f = rows.find((x) => x.key === q(c, 'key'));
    if (f) return { title: f.label, blocks: [form(`field-${f.key}`, 'lister_field_set', 'Save', [text('label', 'Label', f.label, req), select('lister_type', 'Asked of', TYPES, f.lister_type), select('state', 'State', STATES, f.state)], { key: f.key, kind: f.kind, sort: String(f.sort) })] };
    return { title: 'Lister form', blocks: [quiet('The fields "Become a lister" asks. Changes apply to the next application.'),
      list(rows.map((x) => ({ id: x.key, title: x.label, detail: `${FK[x.kind] ?? x.kind} · ${nameOf(TYPES, x.lister_type)} · ${nameOf(STATES, x.state)}`, to: `/admin/lister-fields?key=${x.key}` }))),
      h2('Add a field'), form('add', 'lister_field_set', 'Add field', [text('label', 'Label', '', req), select('lister_type', 'Asked of', TYPES, 'business'), select('state', 'State', STATES), select('kind', 'Kind', [['text', 'One line'], ['textarea', 'Several lines']]), text('help', 'Help text (optional)')])] };
  },
  acts: dos('lister_field_set')
});

page({
  route: '/admin/categories', admin: true,
  get: async (c) => {
    const rows = await asStaff<Array<{ id: string; name: string; deposit_cents: number; requires_approval: boolean; active: boolean }>>('admin_read', 'categories');
    const x = rows.find((r) => r.id === q(c, 'id'));
    if (x) return { title: x.name, blocks: [form(`cat-${x.id}`, 'category_set', 'Save', [yesNo('requires_approval', 'New listings need approval', x.requires_approval), text('deposit', 'Deposit hold (CAD)', x.deposit_cents / 100), yesNo('active', 'Shown on the site', x.active)], { id: x.id })] };
    return { title: 'Categories', blocks: [list(rows.map((r) => ({ id: r.id, title: r.name, detail: `${r.requires_approval ? 'Needs approval' : 'No approval'} · deposit $${r.deposit_cents / 100} · ${r.active ? 'shown' : 'hidden'}`, to: `/admin/categories?id=${r.id}` })))] };
  },
  acts: dos('category_set')
});

interface At { id: string; category_id: string; label: string; kind: string; choices: string[]; required: boolean; is_filter: boolean; sort: number; active: boolean; used: number }
const KIND: Record<string, string> = { text: 'Text', number: 'Number', choice: 'A list', yes_no: 'Yes or no' };
const atFields = (a?: At): Field[] => [text('label', 'Label', a?.label, req), select('kind', 'Kind', Object.entries(KIND), a?.kind ?? 'text'), text('choices', 'Choices for a list, with commas', a?.choices.join(', ')), text('sort', 'Order', a?.sort ?? 100), yesNo('required', 'Required to go live', a?.required ?? false), yesNo('is_filter', 'Use as a filter', a?.is_filter ?? false)];
page({
  route: '/admin/attributes', admin: true,
  get: async (c) => {
    const d = await asStaff<{ categories: Array<{ id: string; name: string }>; attributes: At[] }>('admin_read', 'attributes');
    const a = d.attributes.find((x) => x.id === q(c, 'id', 40)), cat = d.categories.find((x) => x.id === q(c, 'category'));
    if (a) return { title: a.label, blocks: [form(`a-${a.id}`, 'attribute_set', 'Save', atFields(a), { id: a.id }), button('Remove', 'attribute_set', { id: a.id, remove: 'true' }, { confirm: 'Remove this detail? Listings keep their value hidden.', danger: true })] };
    if (cat) return { title: cat.name, blocks: [list(d.attributes.filter((x) => x.category_id === cat.id && x.active).map((x) => ({ id: x.id, title: x.label, detail: `${KIND[x.kind] ?? x.kind}${x.required ? ', required' : ''}${x.is_filter ? ', filter' : ''} · ${x.used} listings`, to: `/admin/attributes?id=${x.id}` })), 'No details yet.'), h2('Add a detail'), form('add', 'attribute_set', 'Add', atFields(), { category_id: cat.id })] };
    return { title: 'Category details', blocks: [quiet('Facts a listing fills in for its category.'), list(d.categories.map((x) => ({ id: x.id, title: x.name, trailing: String(d.attributes.filter((y) => y.category_id === x.id && y.active).length), to: `/admin/attributes?category=${x.id}` })))] };
  },
  acts: dos('attribute_set')
});

interface Row { id: string; kind: string; title: string; status: string; publish_at: string | null; live: boolean; path: string }
interface One { id: string; kind: string; slug: string; title: string; body: string; meta_title: string | null; meta_description: string | null; status: string; publish_at: string | null; sort: number }
const CK: Record<string, string> = { post: 'Blog post', page: 'Page', faq: 'FAQ answer' };
const local = (iso: string | null) => (iso ? new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)).replace(' ', 'T') : '');
const editor = (kind: string, x?: One): Block => form(x ? `edit-${x.id}` : `new-${kind}`, 'content_save', x ? 'Save' : 'Create', [text('title', kind === 'faq' ? 'Question' : 'Title', x?.title, req), long('body', kind === 'faq' ? 'Answer' : 'Text (## for a heading, - for a list item)', x?.body),
  ...(kind !== 'faq' ? [text('slug', 'Address (empty: made from the title)', x?.slug), text('meta_title', 'Search title (20 to 60 characters)', x?.meta_title), long('meta_description', 'Search description (70 to 160 characters)', x?.meta_description), text('publish_at', 'Publish at, Toronto time (2026-12-31T09:00, empty: now)', local(x?.publish_at ?? null))] : [text('sort', 'Order', x?.sort ?? 100)]),
  select('status', 'State', [['draft', 'Draft'], ['published', 'Published']], x?.status ?? 'draft')], { kind, ...(x ? { id: x.id } : {}) });
page({
  route: '/admin/content', admin: true,
  get: async (c) => {
    const id = q(c, 'id', 40), kind = CK[q(c, 'new')] ? q(c, 'new') : '';
    const d = await asStaff<{ rows: Row[]; one: One | null; nav: Array<{ id: string; area: string; label: string; href: string }> }>('admin_read', 'content', { id: /^[0-9a-f-]{36}$/.test(id) ? id : null });
    if (d.one) return { title: `Edit: ${d.one.title}`, blocks: [editor(d.one.kind, d.one), button('Delete', 'content_save', { id: d.one.id, kind: d.one.kind, remove: 'true' }, { confirm: 'Delete this for good?', danger: true })] };
    if (kind) return { title: `New ${CK[kind]!.toLowerCase()}`, blocks: [editor(kind)] };
    return { title: 'Pages, blog and FAQ', blocks: [link('New blog post', '/admin/content?new=post'), link('New page', '/admin/content?new=page'), link('New FAQ answer', '/admin/content?new=faq'),
      list(d.rows.map((r) => ({ id: r.id, title: r.title, detail: `${CK[r.kind] ?? r.kind} · ${r.live ? 'Live' : r.status === 'published' ? 'Waiting for its time' : 'Draft'}${r.publish_at ? ` · ${when(r.publish_at)}` : ''}`, to: `/admin/content?id=${r.id}` })), 'Nothing written yet.', 'Everything written'),
      h2('Header and footer links'), ...(d.nav.length ? d.nav.map((n) => card([p(`${n.area === 'header' ? 'Header' : 'Footer'}: ${n.label} (${n.href})`), button('Remove', 'nav_set', { id: n.id, remove: 'true' }, { quiet: true })])) : [quiet('No extra links.')]),
      form('nav', 'nav_set', 'Add the link', [select('area', 'Where', [['footer', 'Footer'], ['header', 'Header']]), text('sort', 'Order', 100), text('label', 'Label', '', req), text('href', 'Address', '', req)])] };
  },
  acts: dos('content_save', 'nav_set')
});

const SAMPLE = { number: 'AJ-10001', item: 'Cordless drill with two batteries', renter_name: 'The renter', lister_first: 'The lister', when: 'Saturday, May 2, 2026 to Sunday, May 3, 2026', total: '$48.40 CAD', deposit: '$50.00 CAD', cancel_hours: '48', late_refund: '50', lister_terms: 'The lister\'s own terms appear here, as they were when the renter signed.',
  platform: 'Ajar', platform_team: 'Ajar\'s team', platform_terms: 'the Ajar terms of use', platform_role: 'Ajar is the marketplace: it provides the website, the payments and these terms, and it is not a party to the rental. Ajar does not own, store, inspect, deliver or insure the item.' };
page({
  route: '/admin/rental-terms', admin: true,
  get: async () => {
    const a = await (await esign()).rpc<{ title: string; version: number; body: string; published_at?: string } | null>('agreement_current', { p_kind: 'rental_terms' });
    if (!a) return gone();
    const content = await prepareContent(a, SAMPLE);
    return { title: 'Rental terms', blocks: [quiet('What every renter signs on the pay page, with sample values.'), quiet(`Version ${a.version}${a.published_at ? `, in use since ${when(a.published_at)}` : ''}`),
      ...content.blocks.map((b): Block => (b.t === 'title' ? h2(b.text) : b.t === 'h' ? { t: 'h3', text: b.text } : p(b.t === 'li' ? `• ${b.text}` : b.text))),
      note('accent', 'A lawyer\'s review is recommended before launch. To change the text, ask for a new version.')] };
  }
});

page({
  route: '/admin/lister-terms', admin: true,
  get: async () => {
    const d = await asStaff<AdminTerms>('admin_read', 'program_terms'), c = await prepareContent(d.current, d.fields);
    return { title: 'Program terms', blocks: [quiet('What a lister signs to rent out on Ajar. A new version is published on the website, and everybody signs again.'),
      ...(d.on ? [] : [note('accent', 'Nobody is asked to sign yet. This text is a draft: let a lawyer read it first, then turn on asking in Settings.')]),
      kv([['Signed', d.counts.signed], ['Signed an earlier version', d.counts.again], ['Not signed', d.counts.never], ['In use', `Version ${d.current.version}, since ${when(d.current.published_at)}`]]),
      ...c.blocks.map((b): Block => (b.t === 'title' ? h2(b.text) : b.t === 'h' ? { t: 'h3', text: b.text } : p(b.t === 'li' ? `• ${b.text}` : b.text))),
      list(d.listers.map((l) => ({ id: l.id, title: l.name, detail: `${TERMS_STATE[l.state]}${l.signed_at ? `, version ${l.version}, ${when(l.signed_at)}` : ''}`, to: `/staff/accounts/${l.id}` })), 'No approved lister yet.', 'Listers')] };
  }
});

const WHO: Record<string, string> = { all: 'Members and staff', member: 'Members', staff: 'Staff' };
page({
  route: '/admin/terms', admin: true,
  get: async () => {
    const v = await asStaff<{ rows: Array<{ id: number; audience: string; title: string; summary: string; url: string; published_at: string; starts_on: string | null; by: string | null; acks: number }> }>('admin_read', 'terms_notices');
    return { title: 'Terms notices', blocks: [quiet('Use this when the terms, the privacy policy or the rental terms change.'),
      form('publish', 'terms_publish', 'Publish the notice', [text('title', 'Title', 'We\'ve updated our terms', req), long('summary', 'What changed, in a sentence or two', '', req), select('audience', 'For', Object.entries(WHO)), date('from', 'Starts on (listers get this by email)'), text('url', 'Page with the full text', '/terms', req)], {}, 'Show this notice to everyone it is for? It cannot be taken back.'),
      h2('Published'), ...(v.rows.length ? v.rows.map((n) => card([{ t: 'h3', text: n.title }, quiet(`${when(n.published_at)} · ${WHO[n.audience] ?? n.audience}${n.by ? ` · ${n.by}` : ''}${n.starts_on ? ` · starts ${day(n.starts_on)}` : ''} · ${n.url}`), p(n.summary), quiet(`Seen and confirmed by ${n.acks}`)])) : [quiet('No notice has been published.')])] };
  },
  acts: dos('terms_publish')
});

interface St { id: string; label: string; help: string | null; kind: string; choices: string[]; required: boolean; sort: number; active: boolean; category_id: string | null; category: string | null }
const SK: Record<string, string> = { text: 'Short answer', choice: 'Pick one', agree: 'Tick to agree', notes: 'Longer note' };
const stFields = (cats: Array<{ id: string; name: string }>, s?: St): Field[] => [text('label', 'Question renters read', s?.label, req), text('help', 'Help line (optional)', s?.help), select('kind', 'Kind of answer', Object.entries(SK), s?.kind ?? 'text'), select('category_id', 'Category', [['', 'Every category'], ...cats.map((x): [string, string] => [x.id, x.name])], s?.category_id ?? ''),
  text('sort', 'Order (empty: last)', s?.sort), text('choices', 'Answers to pick from, separated by commas', s?.choices.join(', ')), toggle('required', 'Required', s?.required ?? false), ...(s ? [yesNo('active', 'Shown', s.active, 'Yes', 'No, hidden')] : [])];
page({
  route: '/admin/checkout-steps', admin: true,
  get: async (c) => {
    const d = await asStaff<{ on: boolean; steps: St[]; categories: Array<{ id: string; name: string }> }>('staff_read', 'checkout_steps');
    const s = d.steps.find((x) => x.id === q(c, 'id', 40));
    if (s) return { title: s.label, blocks: [form(`step-${s.id}`, 'checkout_step_save', 'Save the step', stFields(d.categories, s), { id: s.id }),
      button('Move up', 'checkout_step_move', { id: s.id, dir: 'up' }, { quiet: true }), button('Move down', 'checkout_step_move', { id: s.id, dir: 'down' }, { quiet: true }),
      button('Remove', 'checkout_step_save', { id: s.id, remove: 'true' }, { confirm: 'Remove this step? Answers already given stay on their rentals.', danger: true })] };
    return { title: 'Checkout steps', blocks: [quiet(`Questions renters answer before they send a rent request.${d.on ? '' : ' Checkout steps are switched off in Settings.'}`),
      list(d.steps.map((x) => ({ id: x.id, title: `${x.sort}. ${x.label}`, detail: `${SK[x.kind] ?? x.kind} · ${x.category ?? 'Every category'} · ${x.required ? 'required' : 'optional'}${x.active ? '' : ' · hidden'}`, to: to('/admin/checkout-steps', { id: x.id }) })), 'No checkout steps yet.'),
      h2('Add a step'), form('add', 'checkout_step_save', 'Add the step', stFields(d.categories))] };
  },
  acts: dos('checkout_step_save', 'checkout_step_move')
});

const GAMES: Record<string, string> = { wheel: 'Prize wheel', doors: 'Pick a door', scratch: 'Scratch card', blackjack: 'Beat the dealer', cups: 'Cups and ball', plinko: 'Disc drop', pack: 'Card pack', coin: 'Coin flip', dice: 'Dice roll', slots: 'Three reels', drop: 'Capsule machine', mystery: 'Mystery boxes', jar: 'Cookie jar' };
page({
  route: '/admin/game', admin: true,
  get: async (c) => {
    const g = await asStaff<{ kinds: Record<string, number>; prizes: Array<{ id: string; label: string; weight: number; active: boolean }>; plays_7d: number; claims_7d: number }>('admin_read', 'prizes');
    const prize = g.prizes.find((x) => x.id === q(c, 'prize', 40)), kind = q(c, 'game');
    if (prize) return { title: prize.label, blocks: [form(`prize-${prize.id}`, 'prize_set', 'Save', [text('weight', 'Weight', prize.weight, req), yesNo('active', 'In the game', prize.active)], { id: prize.id })] };
    if (GAMES[kind]) return { title: GAMES[kind]!, blocks: [form(`game-${kind}`, 'game_kind_set', 'Save', [text('weight', 'Weight (0 turns it off)', g.kinds[kind] ?? 0, req)], { kind })] };
    const total = g.prizes.filter((x) => x.active).reduce((n, x) => n + x.weight, 0) || 1;
    return { title: 'Prize game', blocks: [quiet(`Plays in 7 days: ${g.plays_7d}. Codes claimed: ${g.claims_7d}.`), link('When it shows is in Settings', '/admin/settings'),
      list(g.prizes.map((x) => ({ id: x.id, title: x.label.replace(/^[a-z]/, (l) => l.toUpperCase()), trailing: x.active ? `${Math.round((x.weight / total) * 100)}%` : 'Off', to: `/admin/game?prize=${x.id}` })), 'No prizes.', 'Prizes'),
      list(Object.entries(GAMES).map(([k, l]) => ({ id: k, title: l, trailing: String(g.kinds[k] ?? 0), to: `/admin/game?game=${k}` })), '', 'Games')] };
  },
  acts: dos('prize_set', 'game_kind_set')
});
