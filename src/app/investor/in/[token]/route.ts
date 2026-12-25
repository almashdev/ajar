import { linkGet } from '@almash/kit/investor';
import { investorDeps } from '@/server/investor';

// The emailed sign-in link. Opening it shows a button (mail programs open links); pressing it uses the link, once, and sets a
// 14-day session cookie (kit investor).
export const dynamic = 'force-dynamic';
export function GET(): Response {
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Investor sign-in</title></head><body style="font-family:system-ui;padding:24px"><h1 style="font-size:22px">Investor sign-in</h1><form method="post"><button style="font-size:16px;padding:12px 20px">Open the investor portal</button></form></body></html>';
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
}
export async function POST(_req: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  return linkGet(investorDeps(), (await params).token);
}
