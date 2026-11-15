import { api } from '@/lib/db/repo';
import { currentAccount } from '@/server/account';
import { currentStaff } from '@/server/staff';
import { documents } from '@/integrations/esign';

// A signed copy of rental terms: the renter, the lister of that rental, and staff. Anyone else gets a plain 404, so
// nobody learns whether a document exists.
export const dynamic = 'force-dynamic';
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response('Not found', { status: 404 });
  const [a, s] = await Promise.all([currentAccount(), currentStaff()]);
  if (!a && !s) return new Response('Not found', { status: 404 });
  const d = await api<{ ok: boolean; key?: string; content_type?: string; filename?: string }>('document_access', { id, account_id: a?.id ?? null, staff: !!s });
  if (!d.ok || !d.key) return new Response('Not found', { status: 404 });
  const f = await documents().get(d.key);
  if (!f) return new Response('Not found', { status: 404 });
  return new Response(f.body as BodyInit, { headers: { 'content-type': d.content_type ?? 'application/pdf', 'content-disposition': `attachment; filename="${(d.filename ?? 'ajar-rental-terms.pdf').replace(/[^A-Za-z0-9._-]/g, '')}"`,
    'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' } });
}
