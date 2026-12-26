import { api } from '@/lib/db/repo';
import { shopPhoto } from '@/server/shop-photo';

// A photo of a rental business, from our own address (REQ-051): the page never shows whose server it is on. The address of
// the file comes from the database only, and only while the photo may be shown ("Remove my photos" ends it at once).
export const dynamic = 'force-dynamic';
export async function GET(req: Request, ctx: { params: Promise<{ item: string; n: string }> }) {
  const { item, n } = await ctx.params, gone = () => new Response('Not found', { status: 404 });
  if (!/^[0-9a-f-]{36}$/.test(item) || !/^\d{1,2}$/.test(n)) return gone();
  const a = await api<{ url: string | null }>('source_photo_file', { item_id: item, n: Number(n) });
  if (!a.url) return gone();
  const body = await shopPhoto(a.url, ({ '256': 256, '480': 480 } as Record<string, number>)[new URL(req.url).searchParams.get('w') ?? ''] ?? 1280);
  if (!body) return gone();
  return new Response(body as BodyInit, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=86400', 'x-content-type-options': 'nosniff', 'content-disposition': 'inline' } });
}
