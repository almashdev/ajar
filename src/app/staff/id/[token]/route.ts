import { sha256 } from '@almash/kit/src/auth/crypto.ts';
import { api } from '@/lib/db/repo';
import { currentStaff } from '@/server/staff';
import { storage } from '@/integrations/storage';

// One ID image through the View button's link: the same staff member, within one minute of pressing View (the
// database logged it). Never cached, never indexed, never framed by another site.
export const dynamic = 'force-dynamic';
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const s = await currentStaff();
  if (!s) return new Response('Sign in to continue.', { status: 401 });
  const { token } = await ctx.params;
  if (!/^[A-Za-z0-9_-]{16,200}$/.test(token)) return new Response('Not found', { status: 404 });
  const r = await api<{ ok: boolean; key?: string; content_type?: string }>('id_view_open', { token_sha256: sha256(token), staff_id: s.id });
  if (!r.ok || !r.key) return new Response('This link has expired. Press View again.', { status: 410 });
  const f = await storage().get(r.key);
  if (!f) return new Response('The image is no longer stored.', { status: 404 });
  return new Response(f.body as BodyInit, { headers: { 'content-type': r.content_type ?? f.contentType, 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex', 'x-content-type-options': 'nosniff', 'content-disposition': 'inline' } });
}
