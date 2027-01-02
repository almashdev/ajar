import { api } from '@/lib/db/repo';
import { storage } from '@/integrations/storage';
import { currentAccount } from '@/server/account';

// A lister's own document. Anyone else gets a plain 404.
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox" };
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get('id') ?? '', a = await currentAccount();
  const d = a && /^[0-9a-f-]{36}$/.test(id) ? await api<{ key: string; type: string } | null>('lister_document_file', { account_id: a.id, id }) : null;
  const f = d && (await storage().get(d.key));
  return f ? new Response(f.body as BodyInit, { headers: { ...H, 'content-type': d.type, 'content-disposition': `inline; filename="document.${d.key.split('.').pop()}"` } }) : new Response('Not found', { status: 404, headers: H });
}
