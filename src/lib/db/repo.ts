import 'server-only';
import { createRepo, DbError, type Repo, type SqlClient } from '@almash/kit/src/db/repo.ts';
import { createDoor, type DoorCall } from '@almash/kit/src/db/door.ts';
import { jsonbSafe } from '@almash/kit/src/db/postgres.ts';
import { required } from '@/lib/env';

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
    const sql: SqlClient = { query: async <T,>(text: string, params: readonly unknown[] = []) => { const q = jsonbSafe(text, params); return (await pg.unsafe(q.text, q.params as never[])) as unknown as T[]; } };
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
type ActAs = () => Promise<{ account_id: string; staff_id: string } | null>;
let actAs: ActAs | null = null;
export function setActAsResolver(f: ActAs): void { actAs = f; }
export async function api<T = Record<string, unknown>>(name: string, p: Record<string, unknown> = {}): Promise<T> {
  if (actAs && typeof p.account_id === 'string' && !name.startsWith('act_as_')) {
    const x = await actAs().catch(() => null);
    if (x && x.account_id === p.account_id) p = { ...p, _act_as: x.staff_id };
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
