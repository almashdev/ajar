import { checkUpload, RULES } from '@almash/kit/src/security/upload.ts';
import { storage } from '@/integrations/storage';
import { asStaff, currentStaff } from '@/server/staff';
import { addOnce, failed, uploadKey } from '@/server/uploads';

// The receipt of an expense, a photo or a PDF, from Finance (0288). The type is read from the file itself, the key is built here, and the
// database decides who may add it. A new one takes the place of the old.
export const dynamic = 'force-dynamic';
const MAX = RULES.document.maxBytes;
const no = (message: string, status = 422) => Response.json({ ok: false, message }, { status });
export async function POST(req: Request) {
  const id = new URL(req.url).searchParams.get('expense') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(id)) return no('That expense was not found.', 404);
  const s = await currentStaff().catch(() => null);
  if (!s) return no('Sign in to continue.', 401);
  const tooBig = `That file is larger than ${Math.round(MAX / 1024 / 1024)} MB. Choose a smaller one.`;
  if (Number(req.headers.get('content-length') ?? 0) > MAX + 4096) return no(tooBig, 413);
  let bytes: Uint8Array;
  try { const buf = await req.arrayBuffer(); if (buf.byteLength > MAX) return no(tooBig, 413); bytes = new Uint8Array(buf); } catch { return no('The upload did not arrive. Try again.', 400); }
  const check = checkUpload(bytes, { kind: 'image_or_pdf', maxBytes: MAX });
  if (!check.ok || !['image/jpeg', 'image/png', 'application/pdf'].includes(check.contentType)) return no('That file type is not accepted. Upload a PDF, JPEG or PNG.');
  const sent = uploadKey(req.headers);
  try {
    const r = await addOnce<{ old_key?: string | null }>({ who: s.id, place: 'receipt', key: sent, file: { bytes, contentType: check.contentType }, at: (name) => `receipt/${id.replace(/-/g, '')}/${name}.${check.ext}` },
      (key) => asStaff('staff_do', 'expense_receipt', { id, key, content_type: check.contentType }));
    if (r.old_key && r.old_key !== r.key) await storage().delete(r.old_key).catch(() => null);
    return Response.json({ ok: true });
  } catch (e) { return failed(e, sent, 'The file could not be saved. Try again.'); }
}
