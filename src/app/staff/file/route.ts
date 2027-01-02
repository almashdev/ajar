import { sha256 } from '@almash/kit/src/auth/crypto.ts';
import { api, door } from '@/lib/db/repo';
import { kitCall } from '@/server/bug-guide';
import { storage } from '@/integrations/storage';
import { fileStaff } from '@/server/mobile-views/staff/files';

// Private pictures and files for the store app's staff views (REQ-094), behind a 5-minute signed link (or the web session).
// Each kind asks the same database permission as its website route: /media (media_access), /api/bug-report
// (bug_reports_read) and /staff/id (id_view_open, once the database logged the View). Never cached.
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox" };
const no = (m: string, status: number) => new Response(m, { status, headers: H });
const SAFE = new Set(['image/png', 'image/jpeg', 'image/webp', 'application/pdf']);
async function send(key: string, type: string | null | undefined) {
  const f = await storage().get(key);
  if (!f) return no('Not found', 404);
  const t = type ?? f.contentType;
  return new Response(f.body as BodyInit, { headers: { ...H, 'content-type': SAFE.has(t) ? t : 'application/octet-stream' } });
}
export async function GET(req: Request) {
  const s = await fileStaff(req);
  if (!s) return no('Sign in to continue.', 401);
  const q = new URL(req.url).searchParams, kind = q.get('kind');
  if (kind === 'media') {
    const key = q.get('key') ?? '';
    if (!/^(listing|attach|shop|handover|checkin|catalog|evidence)\/[a-z0-9/_.-]+$/.test(key) || key.includes('..')) return no('Not found', 404);
    const a = await api<{ ok: boolean; content_type: string | null }>('media_access', { key, staff: true });
    return a.ok ? send(key, a.content_type) : no('Not found', 404);
  }
  if (kind === 'bug') {
    const id = q.get('id') ?? '', n = Number(q.get('n') ?? 0);
    if (!/^[0-9a-f-]{36}$/.test(id) || !Number.isInteger(n) || n < 0 || n > 5) return no('Not found', 404);
    const b = await kitCall<{ screenshots?: Array<{ path: string; mime: string }> } | null>('bug_reports_read', { p_by: s.id, p: { id } }).catch(() => null);
    const shot = b?.screenshots?.[n];
    return shot && /^bug-reports\//.test(shot.path) ? send(shot.path, shot.mime) : no('Not found', 404);
  }
  if (kind === 'id') {
    const token = q.get('token') ?? '';
    if (!/^[A-Za-z0-9_-]{16,200}$/.test(token)) return no('Not found', 404);
    const r = await api<{ ok: boolean; key?: string; content_type?: string }>('id_view_open', { token_sha256: sha256(token), staff_id: s.id });
    return r.ok && r.key ? send(r.key, r.content_type) : no('This link has expired. Press View again.', 410);
  }
  if (kind === 'claim') {
    const id = q.get('id') ?? '';
    if (!/^[0-9a-f-]{36}$/.test(id)) return no('Not found', 404);
    // the door checks the role and writes the view in the audit log
    const d = await door<{ key: string; type: string } | null>(s.id, 'staff_do', 'shop_claim_doc', { id }).catch(() => null);
    return d ? send(d.key, d.type) : no('Not found', 404);
  }
  if (kind === 'receipt') {
    const id = q.get('id') ?? '';
    if (!/^[0-9a-f-]{36}$/.test(id)) return no('Not found', 404);
    const d = await door<{ key: string; type: string } | null>(s.id, 'staff_read', 'expenses', { file: id }).catch(() => null);
    return d ? send(d.key, d.type) : no('Not found', 404);
  }
  if (kind === 'listerdoc') {
    const id = q.get('id') ?? '';
    if (!/^[0-9a-f-]{36}$/.test(id)) return no('Not found', 404);
    // the door checks the role and writes in the log who opened it
    const d = await door<{ key: string; type: string } | null>(s.id, 'staff_do', 'lister_document_file', { id }).catch(() => null);
    return d ? send(d.key, d.type) : no('Not found', 404);
  }
  return no('Not found', 404);
}
