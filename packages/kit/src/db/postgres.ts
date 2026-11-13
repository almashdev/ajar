import type { SqlClient } from './repo.ts';

// Adapter for the `postgres` package (porsager). Loaded only by dynamic import so apps that use another driver do not
// pay for it:  const sql = await postgresClient(process.env.DATABASE_URL!);
interface PgSql {
  unsafe(text: string, params?: unknown[]): PromiseLike<unknown[]>;
  begin<R>(fn: (tx: PgSql) => Promise<R>): Promise<R>;
}
const wrap = (pg: PgSql): SqlClient => ({
  async query<T>(text: string, params: readonly unknown[] = []) { return (await pg.unsafe(text, [...params])) as T[]; },
  transaction: <R>(fn: (tx: SqlClient) => Promise<R>) => pg.begin((tx) => fn(wrap(tx)))
});
export async function postgresClient(url: string, opts: Record<string, unknown> = {}): Promise<SqlClient> {
  const mod = (await import('postgres')) as unknown as { default: (url: string, o?: Record<string, unknown>) => PgSql };
  return wrap(mod.default(url, { max: 10, idle_timeout: 20, connect_timeout: 10, prepare: false, ...opts }));
}
