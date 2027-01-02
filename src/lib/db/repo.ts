import 'server-only';
import { createRepo, DbError, type Repo, type SqlClient } from '@almash/kit/src/db/repo.ts';
import { createDoor, type DoorCall } from '@almash/kit/src/db/door.ts';
import { jsonbSafe } from '@almash/kit/src/db/postgres.ts';
import { required } from '@/lib/env';

export const VIEW_ONLY = 'You are only looking at this account. Nothing was changed.';

// The only place the database driver is used. Everything the site does is one of three calls:
//   api(name, params)   app.api: visitors, customers, the tick and the hub contract (the server passes verified ids)
//   door(staff, ...)    app.door: staff, with the role and second-step check in the database
//   learnEntry(name, p) app.learn: guides and the academy (kit learn)
let repoP: Promise<Repo> | null = null;
export function repo(): Promise<Repo> {
  repoP ??= (async () => {
    const { default: postgres } = await import('postgres');
    const pg = postgres(required('DATABASE_URL'), { max: 8, idle_timeout: 20, connect_timeout: 10, prepare: false, onnotice: () => {},
      connection: { statement_timeout: 60_000, lock_timeout: 5_000 } }); // a stuck query or lock ends in an error the page can answer, never a page that hangs
    const sql: SqlClient = { query: async <T,>(text: string, params: readonly unknown[] = []) => {
      const q = jsonbSafe(text, params);
      // a function called past app.api and app.door (chat, signing, guides): while an Admin only looks, it runs in a transaction that cannot write
      if (!/\bapp\.(api|door)\(/.test(q.text) && (await viewing())) {
        try { return (await pg.begin('read only', (tx) => tx.unsafe(q.text, q.params as never[]))) as unknown as T[]; }
        catch (e) { if ((e as { code?: string })?.code === '25006') throw new Refusal(VIEW_ONLY, '42501'); throw e; }
      }
      return (await pg.unsafe(q.text, q.params as never[])) as unknown as T[];
    } };
    return createRepo(sql, { schema: 'app' });
  })();
  return repoP;
}

/** A refusal the database wrote for people (errcode P0001 and friends) or a plain sentence for a raw error. */
export class Refusal extends Error { readonly code: string | undefined; constructor(m: string, code?: string) { super(m); this.name = 'Refusal'; this.code = code; } }
function rethrow(e: unknown): never {
  if (e instanceof DbError) throw new Refusal(e.message, e.code);
  throw e;
}

/** While an Admin acts as a member (YP-16), every call made for that member carries the Admin's id, so the database
 *  checks the window, refuses money, payout and password calls, and audits the call with the Admin as the actor. */
type ActAs = () => Promise<{ account_id: string; staff_id: string; /** only looks: no call may write */ view?: boolean; /** the page is one of the staff portal */ staffPage?: boolean } | null>;
let actAs: ActAs | null = null;
export function setActAsResolver(f: ActAs): void { actAs = f; }
// who signed in, how often, and what broke: about the browser and never about the member, so a page can open while somebody looks
const NOT_THE_MEMBER = new Set(['staff_gate', 'rate', 'site_error_log']);
async function viewing(): Promise<boolean> { const x = actAs ? await actAs().catch(() => null) : null; return !!x?.view && !x.staffPage; }
export async function api<T = Record<string, unknown>>(name: string, p: Record<string, unknown> = {}): Promise<T> {
  if (actAs && !name.startsWith('act_as_') && !NOT_THE_MEMBER.has(name)) {
    const x = await actAs().catch(() => null);
    // View as: every call of every page, with or without the member's id, goes through the read-only gate of app.api
    if (x?.view) { if (!x.staffPage || x.account_id === p.account_id) p = { ...p, _view_as: x.staff_id, _view_account: x.account_id }; }
    else if (x && x.account_id === p.account_id) p = { ...p, _act_as: x.staff_id };
  }
  try { return await (await repo()).rpc<T>('api', { p_name: name, p }, { schema: 'app', context: { api: name } }); } catch (e) { rethrow(e); }
}
/** Guides and the academy (kit learn): app.learn(name, params), the one entry to the app.learn_* functions. The staff id
 *  in the params always comes from the signed-in session (src/features/learn). */
export async function learnEntry<T = unknown>(name: string, p: Record<string, unknown> = {}): Promise<T> {
  try { return await (await repo()).rpc<T>('learn', { p_name: name, p }, { schema: 'app', context: { learn: name } }); } catch (e) { rethrow(e); }
}
export async function door<T = Record<string, unknown>>(staffId: string, call: DoorCall, name: string, p: Record<string, unknown> = {}): Promise<T> {
  try { return await createDoor(await repo(), { schema: 'app' })<T>({ id: staffId, aal: 'aal2' }, call, name, p); } catch (e) { rethrow(e); }
}
/** The words to show a person for any error from a database call. */
export const said = (e: unknown, fallback = 'That did not work. Try again.'): string => (e instanceof Refusal ? e.message : fallback);
