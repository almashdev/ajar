import { checkUpload, RULES } from '@almash/kit/src/security/upload.ts';
import { door } from '@/lib/db/repo';
import { currentStaff } from '@/server/staff';
import { addOnce, failed, uploadKey } from '@/server/uploads';

// A stock photo for a catalog item (YP-24), by Admin or Marketing. Size cap first, the type read from the bytes, the
// key built here; the database checks the role and the item.
export const dynamic = 'force-dynamic';
const no = (message: string, status = 422) => Response.json({ ok: false, message }, { status });
export async function POST(req: Request) {
  const s = await currentStaff();
  if (!s) return no('Sign in to continue.', 401);
  const item = new URL(req.url).searchParams.get('item') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(item)) return no('That catalog item was not found.', 404);
  const max = RULES.photo.maxBytes;
  if (Number(req.headers.get('content-length') ?? 0) > max + 4096) return no(`That photo is larger than ${Math.round(max / 1048576)} MB.`, 413);
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.byteLength > max) return no(`That photo is larger than ${Math.round(max / 1048576)} MB.`, 413);
  const check = checkUpload(bytes, { kind: 'image', maxBytes: max });
  if (!check.ok) return no('That file is not a photo. Upload a JPEG or PNG.');
  const sent = uploadKey(req.headers);
  try {
    const { key } = await addOnce<Record<string, unknown>>({ who: s.id, place: 'catalog', key: sent, file: { bytes, contentType: check.contentType }, at: (name) => `catalog/${item.replace(/-/g, '')}/${name}.${check.ext}` },
      (at) => door(s.id, 'staff_do', 'catalog_photo_add', { item_id: item, key: at, content_type: check.contentType, bytes: bytes.length }));
    return Response.json({ ok: true, key });
  } catch (e) { return failed(e, sent, 'The photo could not be saved. Try again.'); }
}
