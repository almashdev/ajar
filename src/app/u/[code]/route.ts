import { NextResponse } from 'next/server';
import { api, said } from '@/lib/db/repo';
import { appUrl } from '@/lib/env';
import { currentAccount } from '@/server/account';

// An item label (YP-21): the QR code opens /u/<code>. For the lister or the renter of that item's rental right now it
// opens the pickup or return check; anyone else is told plainly.
export const dynamic = 'force-dynamic';
export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  return open(req, (await params).code);
}
export async function open(_req: Request, code: string): Promise<Response> {
  const base = appUrl();
  const a = await currentAccount();
  if (!a) return NextResponse.redirect(`${base}/sign-in?next=${encodeURIComponent(`/u/${code}`)}`, 303);
  try {
    const r = await api<{ request_id: string; stage: string; unit: number }>('unit_open', { account_id: a.id, code });
    return NextResponse.redirect(`${base}/account/requests/${r.request_id}/check?stage=${r.stage}&unit=${r.unit}`, 303);
  } catch (e) { return NextResponse.redirect(`${base}/account/scan?e=${encodeURIComponent(said(e))}`, 303); }
}
