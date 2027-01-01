import 'server-only';
import type { Act, ActResult, Block, Field, Item, Tone, ViewDoc } from '@almash/kit/native-app/view';
import { gateAllows } from '@almash/kit/learn';
import { AREA } from '@/features/staff/areas';
import { roleOpens, shutWords } from '@/features/staff/menu';
import { learn, LEARN } from '@/features/learn/server';
import { appUrl } from '@/lib/env';
import { staffDo } from '@/server/actions/staff';
import { staffPerms } from '@/server/staff';
import { done, formData, gone, refuse, view, type Ctx } from '../registry';
import { numberField } from '../number-fields';
import { fields, MONEY_ACTIONS } from './rules';
import { staffFileLink } from './files';

export type Get = (c: Ctx) => Promise<ViewDoc>;
export type Acts = Record<string, (c: Ctx) => Promise<ActResult>>;
export const may = (c: Ctx, ...roles: string[]) => roles.includes(c.staff!.role);

/** What the app leaves to the website gets a button that opens that page there, under the line that says so. */
function onSite(d: ViewDoc, path: string): ViewDoc {
  const i = d.blocks.findIndex((b) => b.t === 'note' && /\bon the website\b/.test(b.text));
  return i < 0 ? d : { ...d, blocks: [...d.blocks.slice(0, i + 1), link('Open this page on ajar.rent', `${appUrl()}${path}`), ...d.blocks.slice(i + 1)] };
}
/** One staff or Admin page. The website's rules, applied to the read and to every write: the roles whose menu shows the
 *  page (features/staff/menu.ts; `roles` narrows it further), the Admin's per-person "no access", and the academy gate. The database checks the role again on each call. */
export function page(o: { route: string; admin?: boolean; roles?: string[]; get: Get; acts?: Acts }) {
  const menu = o.route.replace(/\/:.*$/, '');
  const stop = async (c: Ctx): Promise<'gate' | null> => {
    if ((o.roles && !may(c, ...o.roles)) || !roleOpens(c.staff!.role, menu)) return refuse('refused', shutWords(menu, c.staff!.role), 403);
    const area = AREA[menu];
    if (area && (await staffPerms())[area] === 'none') return refuse('refused', shutWords(menu, c.staff!.role), 403);
    if (!o.admin && !gateAllows(o.route, LEARN) && (await learn.gate(c.staff!.id).catch(() => null))?.blocked) return 'gate';
    return null;
  };
  view({
    route: o.route, auth: o.admin ? 'admin' : 'staff',
    get: async (c) => ((await stop(c)) ? { title: 'Academy first', blocks: [note('warn', 'Pass your academy path to open the rest of the portal.'), link('Open the academy', LEARN.academy)] } : onSite({ path: c.path, ...(await o.get(c)) }, c.path)),
    ...(o.acts ? { acts: Object.fromEntries(Object.entries(o.acts).map(([k, f]) => [k, async (c: Ctx) => ((await stop(c)) ? refuse('refused', 'Pass your academy path first.', 403) : f(c))])) } : {})
  });
}

/** The website's staffDo, under a name this view chose (never one from the request). */
export async function staffDoIn(name: string, body: Record<string, unknown>, extra?: (fd: FormData) => void): Promise<ActResult> {
  if (MONEY_ACTIONS.has(name)) return refuse('refused', 'That is done on the website.', 403);
  const fd = formData(fields(body));
  extra?.(fd);
  fd.set('_do', name);
  return done(await staffDo(fd));
}
/** Acts named after the staff actions they run. */
export const dos = (...names: string[]): Acts => Object.fromEntries(names.map((n) => [n, (c: Ctx) => staffDoIn(n, c.body)]));

/** A website action that answers by redirecting back with ?error= or ?ok=&m=. */
export async function viaRedirect(f: () => Promise<unknown>): Promise<ActResult> {
  try { await f(); } catch (e) {
    const d = String((e as { digest?: unknown })?.digest ?? '');
    if (!d.startsWith('NEXT_REDIRECT')) throw e;
    const u = new URL(d.split(';')[2] ?? '/', appUrl());
    const error = u.searchParams.get('error') ?? (u.searchParams.get('ok') === '0' ? u.searchParams.get('m') : null);
    if (error) return refuse('refused', error, 422);
    return { message: u.searchParams.get('m') ?? 'Saved.', reload: true };
  }
  return { message: 'Saved.', reload: true };
}

// ---- blocks
type Params = Record<string, string | number | boolean | null>;
export const h2 = (text: string): Block => ({ t: 'h2', text });
export const p = (text: string): Block => ({ t: 'p', text });
export const quiet = (text: string): Block => ({ t: 'quiet', text });
export const note = (tone: Tone, text: string): Block => ({ t: 'note', tone, text });
export const link = (label: string, to: string): Block => ({ t: 'button', label, to, kind: 'quiet' });
export const kv = (rows: Array<[string, unknown]>): Block => ({ t: 'kv', rows: rows.map(([k, v]) => [k, String(v ?? '')]) });
export const list = (items: Item[], empty = 'Nothing here right now.', title?: string): Block => ({ t: 'list', ...(title ? { title } : {}), items, empty });
export const card = (blocks: Array<Block | null | false | undefined>, to?: string): Block => ({ t: 'card', blocks: blocks.filter(Boolean) as Block[], ...(to ? { to } : {}) });
export const chips = (items: Array<[string, string, boolean?]>): Block => ({ t: 'chips', items: items.map(([label, to, on]) => ({ label, to, on })) });
export const image = (src: string, alt: string): Block => ({ t: 'image', src, alt, fit: 'contain' });
export const button = (label: string, act: string, params: Params = {}, o: { confirm?: string; danger?: boolean; quiet?: boolean } = {}): Block => {
  const a: Act = { act, label, params, ...(o.confirm ? { confirm: o.confirm } : {}), ...(o.danger ? { kind: 'danger' } : {}) };
  return { t: 'button', label, act: a, ...(o.quiet || o.danger ? { kind: 'quiet' as const } : {}) };
};
export const form = (id: string, act: string, label: string, f: Field[], params: Params = {}, confirm?: string): Block => ({ t: 'form', id, fields: f, submit: { act, label, params, ...(confirm ? { confirm } : {}) } });

// ---- form fields
type Extra = { required?: boolean; hint?: string };
const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));
export const text = (id: string, label: string, value?: unknown, o: Extra = {}): Field => ({ id, kind: numberField(id) ? 'number' : 'text', label, value: s(value), ...o });
export const long = (id: string, label: string, value?: unknown, o: Extra = {}): Field => ({ id, kind: 'long', label, value: s(value), ...o });
export const email = (id: string, label: string, value?: unknown, o: Extra = {}): Field => ({ id, kind: 'email', label, value: s(value), ...o });
export const date = (id: string, label: string, value?: unknown, o: Extra = {}): Field => ({ id, kind: 'date', label, value: s(value).slice(0, 10), ...o });
export const select = (id: string, label: string, options: Array<[string, string]>, value?: unknown, o: Extra = {}): Field => ({ id, kind: 'select', label, value: s(value ?? options[0]?.[0]), options: options.map(([v, l]) => ({ value: v, label: l })), ...o });
export const toggle = (id: string, label: string, value: boolean): Field => ({ id, kind: 'switch', label, value });
export const yesNo = (id: string, label: string, value: boolean, yes = 'Yes', no = 'No'): Field => select(id, label, [['false', no], ['true', yes]], String(value));
export const req = { required: true };

// ---- helpers
export const UUID = /^[0-9a-f-]{36}$/;
export const idOf = (c: Ctx): string => (UUID.test(c.params.id ?? '') ? c.params.id! : gone());
export const q = (c: Ctx, k: string, max = 80) => (c.query.get(k) ?? '').slice(0, max);
export const to = (path: string, params: Record<string, string>) => { const s2 = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString(); return s2 ? `${path}?${s2}` : path; };
/** A "find" act: the chosen filters become the page's address. */
export const find = (path: string, keys: string[]) => async (c: Ctx): Promise<ActResult> => ({ to: to(path, Object.fromEntries(keys.map((k) => [k, String(c.body[k] ?? '').slice(0, 80)]))) });
export const fileUrl = (c: Ctx, path: string) => staffFileLink(c.staff!, path);
export const mediaUrl = (c: Ctx, key: string) => fileUrl(c, `/staff/file?${new URLSearchParams({ kind: 'media', key })}`);
export const download = async (c: Ctx, path: string, name: string, mime: string): Promise<ActResult> => ({ file: { url: await fileUrl(c, path), name, mime } });
