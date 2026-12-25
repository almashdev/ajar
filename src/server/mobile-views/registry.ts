// One registry for every view of the store app (REQ-094). An area file (public, account, investor, staff, admin) calls
// view() once per website route it covers; the app asks GET /api/m/v1/v/<path> and POST /api/m/v1/v/<path>?act=<act>.
// Views run inside the app's request context (src/server/app-context.ts), so the website's own server functions and
// actions know who is asking. How to add an area: docs/apps/native-parity.md.
import { createRegistry, type ViewDef as KitViewDef } from '@almash/kit/native-app/view-registry';
import type { ActResult, Block } from '@almash/kit/native-app/view';
import type { Result } from '@/features/forms/Form';
import type { Account } from '@/server/account';
import type { Staff } from '@/server/staff';
import type { InvestorMe } from '@almash/kit/investor';

/** public (no token), member (account token), investor, staff, admin (a staff token of an Admin). */
export type Auth = 'public' | 'member' | 'investor' | 'staff' | 'admin';
export interface Ctx {
  /** :name parts of the route, and `rest` for a trailing * */
  params: Record<string, string>;
  query: URLSearchParams;
  body: Record<string, unknown>;
  /** the address the app asked for, for the page reader */
  path: string;
  req: Request;
  /** set when the request carried that kind of token (always set for a view of that auth level) */
  member: Account | null; staff: Staff | null; investor: { me: InvestorMe; cookie: string } | null;
}
export type ViewDef = KitViewDef<Ctx, Auth>;
export class ApiRefusal extends Error {
  constructor(readonly code: 'auth' | 'not_found' | 'refused' | 'rate' | 'bad_request', message: string, readonly status = 400) { super(message); }
}
export const refuse = (code: ApiRefusal['code'], message: string, status = 400): never => { throw new ApiRefusal(code, message, status); };
export const gone = (): never => refuse('not_found', 'That page does not exist.', 404);

const registry = createRegistry<Ctx, Auth>();
export const view = registry.view;
export const find = registry.find;
export const allViews = registry.all;

/** The app's form values as the FormData a website action reads: a switch that is on is "on", off is left out. */
export function formData(values: Record<string, unknown>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) {
    if (v === false || v === null || v === undefined) continue;
    fd.append(k, v === true ? 'on' : v instanceof Blob ? v : String(v));
  }
  return fd;
}
/** A website action's answer as the app's: a refusal in the same words, or the message and where to go next. */
export function done(r: Result): ActResult {
  if (!r.ok) return refuse('refused', r.missing?.length ? `Still needed: ${r.missing.join(', ')}.` : r.message ?? 'That did not work. Try again.', 422);
  return { message: r.message, to: r.go, reload: !r.go };
}
/** A form of the app whose unsent contact becomes a lead: its name in features/leads/names.ts (kit leads, almash REQ-123). */
export const caught = (b: Block, capture: string, started = false): Block => { const more: object = { capture, started }; return { ...b, ...more }; };
/** A view act that is a website action. */
export const run = (action: (fd: FormData) => Promise<Result>) => async (c: Ctx): Promise<ActResult> => done(await action(formData(c.body)));
