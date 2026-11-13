import 'server-only';
import { createRepo, DbError, type Repo, type SqlClient } from '@almash/kit/db/repo.ts';
import { createDoor, type DoorCall } from '@almash/kit/db/door.ts';
import { required } from '@/lib/env';

// The only place the database driver is used. Everything the site does is one of two calls:
//   api(name, params)   app.api: visitors, customers, the tick and the hub contract (the server passes verified ids)
//   door(staff, ...)    app.door: staff, with the role and second-step check in the database
let repoP: Promise<Repo> | null = null;
function repo(): Promise<Repo> {
  repoP ??= (async () => {
    const { default: postgres } = await import('postgres');
    const pg = postgres(required('DATABASE_URL'), { max: 8, idle_timeout: 20, connect_timeout: 10, prepare: false, onnotice: () => {} });
    // The kit sends an object argument as a JSON string cast to jsonb. The driver would encode that string a second
    // time (a jsonb string, not an object), so the parameter is typed text and cast in SQL. (Listed in SHARED_TODO.)
    const sql: SqlClient = { query: async <T,>(text: string, params: readonly unknown[] = []) => (await pg.unsafe(text.replace(/(\$\d+)::jsonb/g, '$1::text::jsonb'), [...params] as never[])) as unknown as T[] };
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

export async function api<T = Record<string, unknown>>(name: string, p: Record<string, unknown> = {}): Promise<T> {
  try { return await (await repo()).rpc<T>('api', { p_name: name, p }, { schema: 'app', context: { api: name } }); } catch (e) { rethrow(e); }
}
export async function door<T = Record<string, unknown>>(staffId: string, call: DoorCall, name: string, p: Record<string, unknown> = {}): Promise<T> {
  try { return await createDoor(await repo(), { schema: 'app' })<T>({ id: staffId, aal: 'aal2' }, call, name, p); } catch (e) { rethrow(e); }
}
/** The words to show a person for any error from a database call. */
export const said = (e: unknown, fallback = 'That did not work. Try again.'): string => (e instanceof Refusal ? e.message : fallback);
