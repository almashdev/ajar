import type { Block, Field } from '@almash/kit/native-app/view';
import type { ActResult } from '@almash/kit/native-app/view';
import { appUrl, env, required } from '@/lib/env';
import { said } from '@/lib/db/repo';
import type { Account } from '@/server/account';
import { appCall } from '@/server/app-context';
import { later, once, UploadLater, uploadKey } from '@/server/uploads';
import type { Result } from '@/features/forms/Form';
import { done, formData, gone, refuse, view, type Ctx } from '../registry';
import { numberField } from '../number-fields';
import { sealFile } from './seal';

export { done, formData, gone, refuse, view, type Ctx };
export const me = (c: Ctx) => c.member!;
export const UUID = /^[0-9a-f-]{36}$/;
export const id = (c: Ctx, k = 'id') => { const v = c.params[k] ?? ''; return UUID.test(v) ? v : gone(); };
/** Facts only: the app never takes a payment, pays out or refunds (docs/apps/native-parity.md). */
export const onWebsite = (what: string, path = '/account'): Block => ({ t: 'panel', blocks: [{ t: 'p', text: `${what} is done on the website.` }, { t: 'button', label: 'Open it on ajar.rent', kind: 'quiet', to: `${appUrl()}${path}` }] });
export const secret = () => env('FILE_LINK_SECRET') ?? required('SESSION_SECRET');

/** A link to one of the person's own files (a website file route or a private picture), good for five minutes. */
export const fileLink = async (path: string, member: string | null = appCall()?.member ?? null) => `${appUrl()}/api/m/v1/file?x=${await sealFile(member, path, secret())}`;
/** Links for private pictures, made together so a document can use them in place. */
export async function pictures(keys: string[]): Promise<(key: string) => string> {
  const m = new Map(await Promise.all(keys.map(async (k) => [k, await fileLink(`/media/${k}`)] as const)));
  return (k) => m.get(k) ?? '';
}
/** A button that saves a file and opens the share sheet. The path comes from the server's own document, checked again. */
export const download = (label: string, path: string, name: string): Block => ({ t: 'button', label, kind: 'quiet', act: { act: 'file', label, params: { path, name } } });
const MIME: Record<string, string> = { pdf: 'application/pdf', csv: 'text/csv', zip: 'application/zip', ics: 'text/calendar', jpg: 'image/jpeg', png: 'image/png' };
export const file = async (c: Ctx): Promise<ActResult> => {
  const path = String(c.body.path ?? ''), name = String(c.body.name ?? 'file').replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 80);
  if (!FILE_PATHS.some((re) => re.test(path))) return refuse('bad_request', 'That file was not found.');
  return { file: { url: await fileLink(path), name, mime: MIME[name.split('.').pop() ?? ''] ?? 'application/octet-stream' } };
};
const U = '[0-9a-f-]{36}';
/** Every path a file link may read. */
export const FILE_PATHS = [new RegExp(`^/account/lister-documents/file\\?id=${U}$`), new RegExp(`^/account/documents/${U}$`), new RegExp(`^/account/labels/labels\\.pdf(\\?listing=${U})?$`), /^\/account\/payouts\/statement\.csv$/, /^\/account\/earnings\/earnings\.csv\?year=20\d\d$/,
  new RegExp(`^/account/privacy/${U}/download\\.zip\\?t=[A-Za-z0-9_%.-]{1,200}$`), new RegExp(`^/account/requests/${U}/calendar\\.ics$`), new RegExp(`^/account/requests/${U}/claim/${U}/kit$`),
  /^\/media\/(listing|attach|shop|handover|checkin|catalog|evidence)\/[a-z0-9/_.-]+$/];

/** A website action as a view act. `fix` adapts the app's values to the fields the web form sends. A link back to the screen itself reloads it. */
export const run = (action: (fd: FormData) => Promise<Result>, fix?: (fd: FormData, c: Ctx) => void) => async (c: Ctx): Promise<ActResult> => {
  const fd = formData(c.body);
  fix?.(fd, c);
  const r = done(await action(fd));
  return r.to && r.to.split('?')[0] === c.path ? { message: r.message ?? 'Saved.', reload: true } : r;
};

/** A button that sends one of the view's acts with fixed values. */
export const button = (label: string, act: string, params: Record<string, string | number | boolean | null> = {}, o: { confirm?: string; kind?: 'primary' | 'quiet' } = {}): Block =>
  ({ t: 'button', label, kind: o.kind ?? 'quiet', act: { act, label, params, ...(o.confirm ? { confirm: o.confirm } : {}) } });
export const form = (fid: string, label: string, act: string, fields: Field[], params: Record<string, string | number | boolean | null> = {}, confirm?: string): Block =>
  ({ t: 'form', id: fid, fields, submit: { act, label, params, ...(confirm ? { confirm } : {}) } });
export const text = (fid: string, label: string, value: unknown = '', required_ = false, hint?: string): Field => ({ id: fid, kind: numberField(fid) ? 'number' : 'text', label, value: value === null || value === undefined ? '' : String(value), required: required_, ...(hint ? { hint } : {}) });
/** Money and counts: the same field with the phone's number keyboard. */
export const amount = (...a: Parameters<typeof text>): Field => ({ ...text(...a), kind: 'number' }) as Field;
/** Fields that only matter for one choice: the app shows them while the field `on` holds one of `values` (apps/ajar-native/src/blocks/Form.tsx). An older app shows them always, as the website does. */
export const only = (on: string, values: string[], fields: Field[]): Field[] => fields.map((f) => ({ ...f, when: { on, values } }));
export const long = (fid: string, label: string, value: unknown = '', required_ = false, hint?: string): Field => ({ id: fid, kind: 'long', label, value: value === null || value === undefined ? '' : String(value), required: required_, ...(hint ? { hint } : {}) });
export const date = (fid: string, label: string, value: unknown = '', required_ = false): Field => ({ id: fid, kind: 'date', label, value: value ? String(value) : '', required: required_ });
export const select = (fid: string, label: string, options: Array<[string, string]>, value: unknown = '', required_ = false): Field =>
  ({ id: fid, kind: 'select', label, value: value === null || value === undefined ? '' : String(value), required: required_, options: options.map(([v, l]) => ({ value: v, label: l })) });
export const toggle = (fid: string, label: string, value: unknown): Field => ({ id: fid, kind: 'switch', label, value: !!value });
export const dollars = (c: unknown) => (typeof c === 'number' ? String(c / 100) : '');
/** Where a `photo` block's pictures go in the phone's upload queue (apps/ajar-native/src/uploads.ts). A group is an id, never a name. */
export interface Behind { group: string; /** the most here, and how many are saved */ max: number; already?: number; /** their keys: a picture leaves the picker once the page shows it */ keys?: string[]; /** the same for one that has no key to show */ saved?: boolean;
  /** the form with the same `wait` is sent once they are in */ hold?: boolean; /** the param that tells the pickers of one group apart */ by?: string; /** false for an ID: never kept on the phone */ keep?: false; front?: boolean }
/** Photos from the phone's library or camera (apps/ajar-native/src/screens/Photo.tsx), each sent by itself to this view's act.
 *  An app from before the queue sends one at a time to the same act. */
export const photo = (label: string, act: string, params: Record<string, string>, { front, ...up }: Behind): Block => ({ t: 'custom', key: 'photo', props: { label, act, params, front: !!front, up } });
export interface Wait { group: string; /** "Pickup check for AJ-1042" */ label: string; href: string; /** where the person goes on */ go?: string; keep?: false;
  needs: Array<{ /** the value of the pickers' `by` */ of?: string; have: number; min: number; words: string }> }
/** A form that needs photos: the app sends it by itself once they are in (kit uploads). An older app sends it at once, and the database refuses it without them. */
export const waits = (b: Block, wait: Wait): Block => { const more: object = { wait }; return { ...b, ...more }; };
/** Sends the picked file to one of the website's upload routes, which check the person, the size and the bytes. The key the phone
 *  made for it goes along: the same file sent twice is stored once, and what can go through later says so (503). */
export const upload = (route: (req: Request) => Promise<Response>, query: (c: Ctx) => Record<string, string>, okMessage: string) => async (c: Ctx): Promise<ActResult> => {
  const f = c.body.file;
  if (!(f instanceof Blob)) return refuse('bad_request', 'Choose a photo first.');
  const key = uploadKey(c.req.headers);
  const res = await route(new Request(`http://app.invalid/upload?${new URLSearchParams(query(c))}`, { method: 'POST', body: f, headers: key ? { 'idempotency-key': key } : {} }));
  const j = (await res.json().catch(() => null)) as { ok?: boolean; message?: string; key?: string } | null;
  if (!j?.ok) return refuse(res.status === 429 ? 'rate' : 'refused', j?.message ?? 'That did not upload. Try again.', key && (res.status === 429 || res.status >= 500) ? res.status : 422);
  return { message: okMessage, reload: true, ...(j.key ? { key: j.key } : {}) };
};
/** A save that needs photos (server/handover.ts), from its button or from the phone's queue: the same key is saved once. */
export const finish = (what: string, save: (a: Account, fd: FormData) => Promise<Result>, fix?: (fd: FormData, c: Ctx) => void) => async (c: Ctx): Promise<ActResult> => {
  const key = uploadKey(c.req.headers);
  return run(async (fd) => {
    try { return await once(me(c).id, `finish-${what}`, key, async () => ({ ...(await save(me(c), fd)) })); }
    catch (e) { return refuse('refused', e instanceof UploadLater ? e.message : said(e), key && later(e) ? 503 : 422); }
  }, fix)(c);
};
