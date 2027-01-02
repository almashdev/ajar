import { checkUpload, RULES } from '@almash/kit/src/security/upload.ts';
import { idPhotoProblem, type SharpLike } from '@almash/kit/src/security/id-photo.ts';
import { api } from '@/lib/db/repo';
import { currentAccount, withinLimit } from '@/server/account';
import { draftFromPhoto } from '@/server/drafts';
import { storage } from '@/integrations/storage';
import { addOnce, failed, once, uploadKey } from '@/server/uploads';

// Uploads: handover check photos (pickup and return, both sides), listing photos, listing files (a manual, a guide, a size chart: PDF, JPEG or PNG) and the shop's logo and
// banner. The size cap comes first (a file over the cap never reaches memory), the type is read from the file's own
// bytes (a renamed .exe or a wrong extension is refused), and the storage key is built here, never from the name. Browsers and
// the app send one request a file behind the person, each with its own key: the same key stores nothing twice (server/uploads.ts).
export const dynamic = 'force-dynamic';
type Kind = 'photo' | 'file' | 'logo' | 'banner' | 'handover' | 'id' | 'checkin' | 'draft' | 'listerdoc';
const RULE: Record<Kind, { kind: 'image' | 'image_or_pdf'; maxBytes: number; noun: string }> = {
  photo: { kind: 'image', maxBytes: RULES.photo.maxBytes, noun: 'photo' }, draft: { kind: 'image', maxBytes: RULES.photo.maxBytes, noun: 'photo' }, file: { kind: 'image_or_pdf', maxBytes: RULES.document.maxBytes, noun: 'file' }, listerdoc: { kind: 'image_or_pdf', maxBytes: RULES.document.maxBytes, noun: 'document' },
  logo: { kind: 'image', maxBytes: 5 * 1024 * 1024, noun: 'logo' }, handover: { kind: 'image', maxBytes: RULES.photo.maxBytes, noun: 'photo' }, checkin: { kind: 'image', maxBytes: RULES.photo.maxBytes, noun: 'photo' }, id: { kind: 'image', maxBytes: RULES.photo.maxBytes, noun: 'photo' }, banner: { kind: 'image', maxBytes: RULES.photo.maxBytes, noun: 'banner' }
};
const no = (message: string, status = 422) => Response.json({ ok: false, message }, { status });
const mb = (n: number) => Math.round(n / 1024 / 1024);
const unquoted = (v: string) => { try { return decodeURIComponent(v); } catch { return ''; } };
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
  if (!(await withinLimit('upload', 400, '1 hour', a.id)) || !(await withinLimit('upload_day', 1000, '1 day', a.id))) return no('That is a lot of uploads. Wait a while and try again.', 429);
  let listing = u.searchParams.get('listing') ?? '';
  if ((kind === 'photo' || kind === 'file') && !/^[0-9a-f-]{36}$/.test(listing)) return no('That listing was not found.', 404);
  const request = u.searchParams.get('request') ?? '';
  if (kind === 'handover' && !/^[0-9a-f-]{36}$/.test(request)) return no('That rental was not found.', 404);
  const visit = u.searchParams.get('visit') ?? '';
  if (kind === 'checkin' && !/^[0-9a-f-]{36}$/.test(visit)) return no('That check-in visit was not found.', 404);
  let bytes: Uint8Array;
  try { const buf = await req.arrayBuffer(); if (buf.byteLength > rule.maxBytes) return no(tooBig, 413); bytes = new Uint8Array(buf); } catch { return no('The upload did not arrive. Try again.', 400); }
  const check = checkUpload(bytes, { kind: rule.kind, maxBytes: rule.maxBytes });
  if (!check.ok) return no(rule.kind === 'image' ? `That file is not a photo. Upload a JPEG or PNG${kind === 'photo' || kind === 'draft' ? '' : ` ${rule.noun}`}.` : 'That file type is not accepted. Upload a PDF, JPEG or PNG.');
  const side = u.searchParams.get('side') === 'selfie' ? 'selfie' : 'front', sent = uploadKey(req.headers), mine = a.id.replace(/-/g, '');
  const name = unquoted(req.headers.get('x-file-name') ?? '');
  const file = { content_type: check.contentType, bytes: bytes.length };
  if (kind === 'id') {   // a photo nobody can read is asked for again at once, with the reason; the next one goes to Trust and Safety
    const why = await idPhotoProblem((await import('sharp')).default as unknown as SharpLike, bytes, a.id, side);
    if (why) return no(why);
  }
  try {
    let draft: { id: string; title: string } | null = null;
    if (kind === 'draft') {   // a photo of a set: its own draft, titled from the file's name
      draft = await once(a.id, 'draft', sent, async () => ({ ...(await draftFromPhoto(a.id, name)) }));
      listing = draft.id;
    }
    // ID images (ID checks): kept under id/, never served by /media; staff open them only through a one-minute link
    // a lister's own documents the same way: under listerdoc/, read by that lister and by the team through their own routes
    const folder = kind === 'listerdoc' ? `listerdoc/${mine}/` : kind === 'id' ? `id/${mine}/` : kind === 'checkin' ? `checkin/${visit.replace(/-/g, '')}/` : kind === 'handover' ? `handover/${request.replace(/-/g, '')}/` : kind === 'photo' || kind === 'draft' ? `listing/${listing.replace(/-/g, '')}/` : kind === 'file' ? `attach/${listing.replace(/-/g, '')}/` : `shop/${mine}/${kind}-`;
    const { key, ...r } = await addOnce<Record<string, unknown>>({ who: a.id, place: `upload-${kind}`, key: sent, file: { bytes, contentType: check.contentType }, at: (name) => `${folder}${name}.${check.ext}` }, async (at) => {
      if (kind === 'id') {
        const x = await api<{ old_key: string | null }>('id_add', { account_id: a.id, side, key: at, ...file });
        if (x.old_key && x.old_key !== at) await storage().delete(x.old_key).catch(() => null);
        return {};
      }
      if (kind === 'listerdoc') { await api('lister_document_add', { account_id: a.id, doc: u.searchParams.get('doc') ?? '', until: u.searchParams.get('until') ?? '', note: u.searchParams.get('note') ?? '', key: at, ...file }); return {}; }
      return kind === 'checkin' ? api('checkin_photo_add', { account_id: a.id, id: visit, key: at, ...file })
        : kind === 'handover' ? api('handover_photo_add', { account_id: a.id, id: request, stage: u.searchParams.get('stage') ?? '', item: u.searchParams.get('item') ?? '0', key: at, ...file })
        : kind === 'photo' || kind === 'draft' ? api('photo_add', { account_id: a.id, listing_id: listing, key: at, ...file, picked: u.searchParams.get('picked') ?? '' })
        : kind === 'file' ? api('attachment_add', { account_id: a.id, listing_id: listing, key: at, ...file, label: (u.searchParams.get('label') || name.replace(/\.[a-z0-9]+$/i, '')).slice(0, 80) })
        // only this picture: the logo and the banner can arrive together
        : api('shop_save', { ...(await api('shop_mine', { account_id: a.id })), logo_key: undefined, banner_key: undefined, account_id: a.id, [`${kind}_key`]: at });
    });
    return Response.json({ ok: true, ...(kind === 'id' || kind === 'listerdoc' ? {} : { key }), ...r, ...draft });
  } catch (e) { return failed(e, sent, `The ${rule.noun} could not be saved. Try again.`); }
}
