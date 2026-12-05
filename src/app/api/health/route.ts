import { api } from '@/lib/db/repo';
import { SCHEMA_MARKER } from '@/lib/schema-marker';
import { env, SLUG } from '@/lib/env';
import { payments } from '@/integrations/payments';

// {ok, biz, version, schema, db_schema, payments}. ok is false (503) when the database is unreachable or older than this
// build, or when the payments setting is wrong (a processor setting that is not airwallex, helcim, off or fake): the deploy
// waits for a healthy answer, so a wrong payments setting stops it instead of serving a site that cannot take money.
export const dynamic = 'force-dynamic';
export async function GET() {
  let db: string | null = null;
  try { db = String((await api<{ db_schema: number }>('health')).db_schema).padStart(4, '0'); } catch { db = null; }
  let pay: string;
  try { pay = payments().mode; } catch { pay = 'misconfigured'; }
  const ok = db !== null && Number(SCHEMA_MARKER) <= Number(db) && pay !== 'misconfigured';
  return Response.json({ ok, biz: SLUG, version: env('APP_VERSION') ?? env('BUILD_VERSION') ?? 'dev', schema: SCHEMA_MARKER, db_schema: db, payments: pay }, { status: ok ? 200 : 503, headers: { 'cache-control': 'no-store' } });
}
