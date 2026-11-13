import { api } from '@/lib/db/repo';
import { SCHEMA_MARKER } from '@/lib/schema-marker';
import { env, SLUG } from '@/lib/env';

// {ok, biz, version, schema, db_schema}. ok is false (503) when the database is unreachable or older than this build.
export const dynamic = 'force-dynamic';
export async function GET() {
  let db: string | null = null;
  try { db = String((await api<{ db_schema: number }>('health')).db_schema).padStart(4, '0'); } catch { db = null; }
  const ok = db !== null && Number(SCHEMA_MARKER) <= Number(db);
  return Response.json({ ok, biz: SLUG, version: env('APP_VERSION') ?? env('BUILD_VERSION') ?? 'dev', schema: SCHEMA_MARKER, db_schema: db }, { status: ok ? 200 : 503, headers: { 'cache-control': 'no-store' } });
}
