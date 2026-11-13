import { checkUpload } from '@almash/kit/security/upload.ts';
import { api, said } from '@/lib/db/repo';
import { currentAccount, withinLimit } from '@/server/account';
import { storage } from '@/integrations/storage';

// Listing photo upload. The size cap comes first (25 MB uploads never reach memory), the type is read from the
// file's own bytes (a renamed .exe or a wrong extension is refused), and the storage key is built here.
export const dynamic = 'force-dynamic';
const MAX = 12 * 1024 * 1024;
const no = (message: string, status = 422) => Response.json({ ok: false, message }, { status });
export async function POST(req: Request) {
  const a = await currentAccount();
  if (!a) return no('Sign in to continue.', 401);
  const len = Number(req.headers.get('content-length') ?? 0);
  if (len > MAX + 4096) return no('That photo is larger than 12 MB. Choose a smaller one.', 413);
  if (!(await withinLimit('upload', 60, '1 hour', a.id))) return no('That is a lot of uploads. Wait a while and try again.', 429);
  const listing = new URL(req.url).searchParams.get('listing') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(listing)) return no('That listing was not found.', 404);
  let bytes: Uint8Array;
  try { const buf = await req.arrayBuffer(); if (buf.byteLength > MAX) return no('That photo is larger than 12 MB. Choose a smaller one.', 413); bytes = new Uint8Array(buf); } catch { return no('The upload did not arrive. Try again.', 400); }
  const check = checkUpload(bytes, { kind: 'image', maxBytes: MAX });
  if (!check.ok) return no(check.message === 'Upload a JPEG or PNG photo.' ? 'That file is not a photo. Upload a JPEG or PNG.' : check.message);
  const key = `listing/${listing.replace(/-/g, '')}/${crypto.randomUUID().replace(/-/g, '')}.${check.ext}`;
  try {
    await storage().put(key, bytes, check.contentType);
    const r = await api<{ id: string; key: string; count: number }>('photo_add', { account_id: a.id, listing_id: listing, key, content_type: check.contentType, bytes: bytes.length });
    return Response.json({ ok: true, ...r });
  } catch (e) { await storage().delete(key).catch(() => null); return no(said(e, 'The photo could not be saved. Try again.')); }
}
