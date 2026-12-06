import { readBugReport, bugShotKey } from '@almash/kit/src/bug-report/server.ts';
import { storage } from '@/integrations/storage';
import { kitCall } from '@/server/bug-guide';
import { currentStaff } from '@/server/staff';
import { SCHEMA_MARKER } from '@/lib/schema-marker';

// Report a bug (0082; kit bug-report, as the Almash site has it): POST the form a BugReportButton sends (checked and
// cleaned again here), the pictures kept in kit storage (private, bug-reports/<id>/, key made here). GET ?id=<report>&n=<i>:
// one picture, for its reporter or an Admin (the database decides who may read the report). Never cached.
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'private, no-store' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const words = (e: unknown, d: string) => (e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : d);
type Shot = { path: string; mime: string; bytes: number; kind: string };

export async function POST(req: Request) {
  const st = await currentStaff();
  if (!st) return Response.json({ ok: false, message: 'Sign in again.' }, { status: 401, headers: H });
  const host = req.headers.get('host') ?? 'ejar.rent';
  const r = await readBugReport(await req.formData().catch(() => null), { origin: `https://${host}`, portals: ['staff'], schema: SCHEMA_MARKER, userAgent: req.headers.get('user-agent') });
  if (!r.ok) return Response.json({ ok: false, message: r.message }, { status: r.status, headers: H });
  try {
    const shots: Shot[] = [];
    for (const s of r.shots) {
      const path = bugShotKey(r.report.id, s.ext);
      await storage().put(path, s.bytes, s.mime);
      shots.push({ path, mime: s.mime, bytes: s.bytes.length, kind: s.kind });
    }
    const out = await kitCall<{ id: string; number: string }>('bug_report_create', { p_by: st.id, p: { ...r.report, portal: 'staff', screenshots: shots } });
    return Response.json({ ok: true, data: out }, { headers: H });
  } catch (e) {
    return Response.json({ ok: false, message: words(e, 'The report was not sent.') }, { status: 400, headers: H });
  }
}

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const id = q.get('id') ?? '', n = Number(q.get('n') ?? 0);
  if (!UUID.test(id) || !Number.isInteger(n) || n < 0 || n > 5) return new Response('Unknown picture.', { status: 400, headers: H });
  const st = await currentStaff();
  if (!st) return new Response('Sign in again.', { status: 401, headers: H });
  const b = await kitCall<{ screenshots?: Shot[] } | null>('bug_reports_read', { p_by: st.id, p: { id } }).catch(() => null);
  const shot = b?.screenshots?.[n];
  const got = shot && /^bug-reports\//.test(shot.path) ? await storage().get(shot.path) : null;
  if (!shot || !got) return new Response('No such picture.', { status: 404, headers: H });
  return new Response(Buffer.from(got.body), { headers: { 'content-type': ['image/png', 'image/jpeg', 'image/webp'].includes(shot.mime) ? shot.mime : 'application/octet-stream', ...H,
    'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox" } });
}
