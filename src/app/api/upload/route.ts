import { checkUpload, RULES } from '@almash/kit/src/security/upload.ts';
import { api, said } from '@/lib/db/repo';
import { currentAccount, withinLimit } from '@/server/account';
import { storage } from '@/integrations/storage';

// Uploads: handover check photos (pickup and return, both sides), listing photos, listing files (a manual, a guide, a size chart: PDF, JPEG or PNG) and the shop's logo and
// banner. The size cap comes first (a file over the cap never reaches memory), the type is read from the file's own
// bytes (a renamed .exe or a wrong extension is refused), and the storage key is built here, never from the name.
export const dynamic = 'force-dynamic';
type Kind = 'photo' | 'file' | 'logo' | 'banner' | 'handover' | 'id' | 'checkin';
const RULE: Record<Kind, { kind: 'image' | 'image_or_pdf'; maxBytes: number; noun: string }> = {
  photo: { kind: 'image', maxBytes: RULES.photo.maxBytes, noun: 'photo' }, file: { kind: 'image_or_pdf', maxBytes: RULES.document.maxBytes, noun: 'file' },
  logo: { kind: 'image', maxBytes: 5 * 1024 * 1024, noun: 'logo' }, handover: { kind: 'image', maxBytes: RULES.photo.maxBytes, noun: 'photo' }, checkin: { kind: 'image', maxBytes: RULES.photo.maxBytes, noun: 'photo' }, id: { kind: 'image', maxBytes: RULES.photo.maxBytes, noun: 'photo' }, banner: { kind: 'image', maxBytes: RULES.photo.maxBytes, noun: 'banner' }
};
const no = (message: string, status = 422) => Response.json({ ok: false, message }, { status });
const mb = (n: number) => Math.round(n / 1024 / 1024);
export async function POST(req: Request) {
  const a = await currentAccount();
  if (!a) return no('Sign in to continue.', 401);
  const u = new URL(req.url);
  const kind = (u.searchParams.get('kind') ?? 'photo') as Kind;
  const rule = RULE[kind];
  if (!rule) return no('That upload is not available.', 400);
  const tooBig = `That ${rule.noun} is larger than ${mb(rule.maxBytes)} MB. Choose a smaller one.`;
  const len = Number(req.headers.get('content-length') ?? 0);
  if (len > rule.maxBytes + 4096) return no(tooBig, 413);
  if (!(await withinLimit('upload', 60, '1 hour', a.id))) return no('That is a lot of uploads. Wait a while and try again.', 429);
  const listing = u.searchParams.get('listing') ?? '';
  if ((kind === 'photo' || kind === 'file') && !/^[0-9a-f-]{36}$/.test(listing)) return no('That listing was not found.', 404);
  const request = u.searchParams.get('request') ?? '';
  if (kind === 'handover' && !/^[0-9a-f-]{36}$/.test(request)) return no('That rental was not found.', 404);
  const visit = u.searchParams.get('visit') ?? '';
  if (kind === 'checkin' && !/^[0-9a-f-]{36}$/.test(visit)) return no('That check-in visit was not found.', 404);
  let bytes: Uint8Array;
  try { const buf = await req.arrayBuffer(); if (buf.byteLength > rule.maxBytes) return no(tooBig, 413); bytes = new Uint8Array(buf); } catch { return no('The upload did not arrive. Try again.', 400); }
  const check = checkUpload(bytes, { kind: rule.kind, maxBytes: rule.maxBytes });
  if (!check.ok) return no(rule.kind === 'image' ? `That file is not a photo. Upload a JPEG or PNG${kind === 'photo' ? '' : ` ${rule.noun}`}.` : 'That file type is not accepted. Upload a PDF, JPEG or PNG.');
  const id = crypto.randomUUID().replace(/-/g, '');
  const side = u.searchParams.get('side') === 'selfie' ? 'selfie' : 'front';
  // ID images (ID checks): kept under id/, never served by /media; staff open them only through a one-minute link
  const key = kind === 'id' ? `id/${a.id.replace(/-/g, '')}/${id}.${check.ext}` : kind === 'checkin' ? `checkin/${visit.replace(/-/g, '')}/${id}.${check.ext}` : kind === 'handover' ? `handover/${request.replace(/-/g, '')}/${id}.${check.ext}` : kind === 'photo' ? `listing/${listing.replace(/-/g, '')}/${id}.${check.ext}` : kind === 'file' ? `attach/${listing.replace(/-/g, '')}/${id}.${check.ext}` : `shop/${a.id.replace(/-/g, '')}/${kind}-${id}.${check.ext}`;
  try {
    await storage().put(key, bytes, check.contentType);
    if (kind === 'id') {
      const r = await api<{ old_key: string | null }>('id_add', { account_id: a.id, side, key, content_type: check.contentType, bytes: bytes.length });
      if (r.old_key) await storage().delete(r.old_key).catch(() => null);
      return Response.json({ ok: true });
    }
    const r = kind === 'checkin' ? await api<{ count: number }>('checkin_photo_add', { account_id: a.id, id: visit, key, content_type: check.contentType, bytes: bytes.length })
      : kind === 'handover' ? await api<{ item: number }>('handover_photo_add', { account_id: a.id, id: request, stage: u.searchParams.get('stage') ?? '', item: u.searchParams.get('item') ?? '0', key, content_type: check.contentType, bytes: bytes.length })
      : kind === 'photo' ? await api<{ id: string; key: string; count: number }>('photo_add', { account_id: a.id, listing_id: listing, key, content_type: check.contentType, bytes: bytes.length })
      : kind === 'file' ? await api<{ id: string; key: string; label: string }>('attachment_add', { account_id: a.id, listing_id: listing, key, content_type: check.contentType, bytes: bytes.length, label: (u.searchParams.get('label') ?? '').slice(0, 80) })
      : await api<{ handle: string }>('shop_save', { ...(await api<Record<string, unknown>>('shop_mine', { account_id: a.id })), account_id: a.id, [`${kind}_key`]: key });
    return Response.json({ ok: true, key, ...r });
  } catch (e) { await storage().delete(key).catch(() => null); return no(said(e, `The ${rule.noun} could not be saved. Try again.`)); }
}
