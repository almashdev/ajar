import { checkUpload, RULES } from '@almash/kit/src/security/upload.ts';
import { api, said } from '@/lib/db/repo';
import { currentAccount, withinLimit } from '@/server/account';
import { asStaff, currentStaff } from '@/server/staff';
import { storage } from '@/integrations/storage';

// Evidence for a charge: a photo or a PDF (a ticket, an invoice) from the lister, the renter or the team. The size cap
// comes first, the type is read from the file's own bytes, and the storage key is built here. The database decides
// who may add to which charge; a refused file is removed again.
export const dynamic = 'force-dynamic';
const MAX = RULES.document.maxBytes;
const no = (message: string, status = 422) => Response.json({ ok: false, message }, { status });
export async function POST(req: Request) {
  const u = new URL(req.url);
  const claim = u.searchParams.get('claim') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(claim)) return no('That charge was not found.', 404);
  const asTeam = u.searchParams.get('as') === 'staff';
  const [a, st] = await Promise.all([asTeam ? null : currentAccount(), asTeam ? currentStaff().catch(() => null) : null]);
  if (!a && !st) return no('Sign in to continue.', 401);
  const tooBig = `That file is larger than ${Math.round(MAX / 1024 / 1024)} MB. Choose a smaller one.`;
  if (Number(req.headers.get('content-length') ?? 0) > MAX + 4096) return no(tooBig, 413);
  if (a && !(await withinLimit('upload', 60, '1 hour', a.id))) return no('That is a lot of uploads. Wait a while and try again.', 429);
  let bytes: Uint8Array;
  try { const buf = await req.arrayBuffer(); if (buf.byteLength > MAX) return no(tooBig, 413); bytes = new Uint8Array(buf); } catch { return no('The upload did not arrive. Try again.', 400); }
  const check = checkUpload(bytes, { kind: 'image_or_pdf', maxBytes: MAX });
  if (!check.ok) return no('That file type is not accepted. Upload a PDF, JPEG or PNG.');
  const key = `evidence/${claim.replace(/-/g, '')}/${crypto.randomUUID().replace(/-/g, '')}.${check.ext}`;
  const p = { key, content_type: check.contentType, bytes: bytes.length, label: (u.searchParams.get('label') ?? '').slice(0, 200), kind: u.searchParams.get('kind') ?? '' };
  try {
    await storage().put(key, bytes, check.contentType);
    const r = st ? await asStaff<{ missing: string[] }>('staff_do', 'claim_evidence_add', { id: claim, ...p }) : await api<{ missing: string[] }>('claim_evidence_add', { account_id: a!.id, claim_id: claim, ...p });
    return Response.json({ ok: true, missing: r.missing });
  } catch (e) { await storage().delete(key).catch(() => null); return no(said(e, 'The file could not be saved. Try again.')); }
}
