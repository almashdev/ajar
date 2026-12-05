import { Jsonb, type SqlClient } from './repo.ts';

// Adapter for the `postgres` package (porsager). Loaded only by dynamic import so apps that use another driver do not
// pay for it:  const sql = await postgresClient(process.env.DATABASE_URL!);
interface PgSql {
  unsafe(text: string, params?: unknown[]): PromiseLike<unknown[]>;
  begin<R>(fn: (tx: PgSql) => Promise<R>): Promise<R>;
  end?(): Promise<void>;
}
// jsonb parameters. The driver asks the server for each parameter's type and JSON-encodes whatever it is given for a
// jsonb one, so a value that is ALREADY JSON text was encoded twice and arrived as a jsonb string, not an object.
// Every `$n::jsonb` is therefore sent as text (`$n::text::jsonb`), JSON-encoded here exactly once: a string at that
// position is taken as JSON text, anything else is encoded. Without a cast, a `jsonb(value)` wrapper is unwrapped and
// the driver encodes it once from the type the server describes.
export function jsonbSafe(text: string, params: readonly unknown[]): { text: string; params: unknown[] } {
  const out: unknown[] = params.map((p) => (p instanceof Jsonb ? p.value ?? null : p));
  const fixed = text.replace(/\$(\d+)::jsonb\b/g, (_m, n: string) => {
    const i = Number(n) - 1;
    if (i < out.length && out[i] !== null && out[i] !== undefined && typeof out[i] !== 'string') out[i] = JSON.stringify(out[i]);
    return `$${n}::text::jsonb`;
  });
  return { text: fixed, params: out };
}
const wrap = (pg: PgSql): SqlClient => ({
  async query<T>(text: string, params: readonly unknown[] = []) { const q = jsonbSafe(text, params); return (await pg.unsafe(q.text, q.params)) as T[]; },
  transaction: <R>(fn: (tx: SqlClient) => Promise<R>) => pg.begin((tx) => fn(wrap(tx)))
});
export async function postgresClient(url: string, opts: Record<string, unknown> = {}): Promise<SqlClient & { end(): Promise<void> }> {
  const mod = (await import('postgres')) as unknown as { default: (url: string, o?: Record<string, unknown>) => PgSql };
  const pg = mod.default(url, { max: 10, idle_timeout: 20, connect_timeout: 10, prepare: false, ...opts });
  return { ...wrap(pg), end: async () => { await pg.end?.(); } };
}
