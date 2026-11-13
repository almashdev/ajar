import type { Repo } from './repo.ts';

// The one door for staff (spec 3.4): `app.door(p_staff uuid, p_aal text, p_call text, p_name text, p jsonb)` sets the
// acting staff member, refuses without the second factor, checks the role and dispatches to an allow-listed function.
// The TypeScript side only calls it; the rules are in SQL (sql/door.sql.tmpl) and tested there.

export const DOOR_CALLS = ['admin_read', 'admin_do', 'staff_read', 'staff_do', 'ops_read', 'ops_do'] as const;
export type DoorCall = (typeof DOOR_CALLS)[number];
const READS = new Set<DoorCall>(['admin_read', 'staff_read', 'ops_read']);
export const isRead = (c: DoorCall) => READS.has(c);

export interface DoorUser { id: string; aal: 'aal1' | 'aal2' | null }

/** A read asked twice in one render goes to the database once when a request-scoped cache is given (React's cache()). */
export type RequestCache = <A extends unknown[], R>(fn: (...a: A) => Promise<R>) => (...a: A) => Promise<R>;

export function createDoor(repo: Repo, o: { cache?: RequestCache; schema?: string } = {}) {
  const cached = o.cache?.(async (key: string): Promise<unknown> => {
    const a = JSON.parse(key) as { p_staff: string; p_aal: string; p_call: string; p_name: string; p: Record<string, unknown> };
    return repo.rpc('door', a, { schema: o.schema });
  });
  return async function door<T = Record<string, unknown>>(user: DoorUser, call: DoorCall, name: string | null, params: Record<string, unknown> = {}): Promise<T> {
    if (!DOOR_CALLS.includes(call)) throw new Error(`Unknown door call ${call}`);
    const args = { p_staff: user.id, p_aal: user.aal ?? '', p_call: call, p_name: name ?? '', p: params };
    if (cached && isRead(call)) return (await cached(JSON.stringify(args))) as T;
    return await repo.rpc<T>('door', args, { schema: o.schema, context: { call, name } });
  };
}

/** Money actions are tagged; the business refuses them while the hub is unreachable and asks for a fresh second factor. */
export const MONEY_TAG = 'money';
