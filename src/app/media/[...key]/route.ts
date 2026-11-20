import { api } from '@/lib/db/repo';
import { currentAccount } from '@/server/account';
import { currentStaff } from '@/server/staff';
import { storage } from '@/integrations/storage';

// Files are served by the app after a permission check: photos and files of live listings and live shops' pictures
// to everyone, anything else only to its owner or to staff. Listing files (manuals, guides) download as attachments.
export const dynamic = 'force-dynamic';
export async function GET(_req: Request, ctx: { params: Promise<{ key: string[] }> }) {
  const key = (await ctx.params).key.join('/');
  if (!/^(listing|attach|shop|handover|catalog|evidence)\/[a-z0-9/_.-]+$/.test(key) || key.includes('..')) return new Response('Not found', { status: 404 });
  let a = await api<{ ok: boolean; content_type: string | null; filename?: string; download?: boolean }>('media_access', { key });
  let isPublic = a.ok;
  if (!a.ok) {
    const [acc, staff] = await Promise.all([currentAccount(), currentStaff().catch(() => null)]);
    if (acc || staff) a = await api('media_access', { key, account_id: acc?.id, staff: !!staff });
    isPublic = false;
  }
  if (!a.ok) return new Response('Not found', { status: 404 });
  const f = await storage().get(key);
  if (!f) return new Response('Not found', { status: 404 });
  return new Response(f.body as BodyInit, { headers: { 'content-type': a.content_type ?? f.contentType, 'cache-control': isPublic ? 'public, max-age=86400, immutable' : 'private, no-store', 'x-content-type-options': 'nosniff', 'content-disposition': a.download ? `attachment; filename="${(a.filename ?? 'file').replace(/[^A-Za-z0-9 ._-]/g, '')}"` : 'inline' } });
}
