import { api } from '@/lib/db/repo';
import { currentAccount } from '@/server/account';
import { currentStaff } from '@/server/staff';
import { storage } from '@/integrations/storage';
import { smallPhoto } from '@/server/small-photo';

// Files are served by the app after a permission check: photos and files of live listings and live shops' pictures
// to everyone, anything else only to its owner or to staff. Listing files (manuals, guides) download as attachments.
export const dynamic = 'force-dynamic';
export async function GET(req: Request, ctx: { params: Promise<{ key: string[] }> }) {
  const key = (await ctx.params).key.join('/');
  if (!/^(listing|attach|shop|handover|checkin|catalog|evidence)\/[a-z0-9/_.-]+$/.test(key) || key.includes('..')) return new Response('Not found', { status: 404 });
  let a = await api<{ ok: boolean; content_type: string | null; filename?: string; download?: boolean; render?: string; serve_key?: string | null; serve_type?: string | null }>('media_access', { key });
  let isPublic = a.ok;
  if (!a.ok) {
    const [acc, staff] = await Promise.all([currentAccount(), currentStaff().catch(() => null)]);
    if (acc || staff) a = await api('media_access', { key, account_id: acc?.id, staff: !!staff });
    isPublic = false;
  }
  if (!a.ok) return new Response('Not found', { status: 404 });
  // a listing photo whose studio render passed the gate is served as the render; until then the real photo, kept a
  // short while only, so the render shows soon after it passes (0084)
  const served = a.serve_key && /^listing\/render\/[a-z0-9/_.-]+$/.test(a.serve_key) ? a.serve_key : null;
  const rf = served ? await storage().get(served) : null;
  const f = rf ?? await storage().get(key);
  if (!f) return new Response('Not found', { status: 404 });
  const small = isPublic && !a.download && key.startsWith('listing/') && new URL(req.url).searchParams.get('w') === '256' ? await smallPhoto(served && rf ? served : key, f.body) : null;
  const waiting = !rf && (a.render === 'queued' || a.render === 'rendering' || a.render === 'redo');
  return new Response((small ?? f.body) as BodyInit, { headers: { 'content-type': small ? 'image/jpeg' : (rf ? a.serve_type : null) ?? a.content_type ?? f.contentType, 'cache-control': isPublic ? (waiting ? 'public, max-age=600' : 'public, max-age=86400, immutable') : 'private, no-store', 'x-content-type-options': 'nosniff', 'content-disposition': a.download ? `attachment; filename="${(a.filename ?? 'file').replace(/[^A-Za-z0-9 ._-]/g, '')}"` : 'inline' } });
}
