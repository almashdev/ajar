import { inApp } from '@/server/app-context';
import { openFile } from '@/server/mobile-views/account/seal';
import { FILE_PATHS, secret } from '@/server/mobile-views/account/common';
import { investorDeps } from '@/server/investor';
import { fileGet } from '@almash/kit/investor';
import { GET as media } from '@/app/media/[...key]/route';
import { GET as document } from '@/app/(site)/account/(skeleton)/documents/[id]/route';
import { GET as labels } from '@/app/(site)/account/(skeleton)/labels/labels.pdf/route';
import { GET as statement } from '@/app/(site)/account/(skeleton)/payouts/statement.csv/route';
import { GET as earnings } from '@/app/(site)/account/(skeleton)/earnings/earnings.csv/route';
import { GET as privacyZip } from '@/app/(site)/account/(skeleton)/privacy/[id]/download.zip/route';
import { GET as calendar } from '@/app/(site)/account/requests/[id]/calendar.ics/route';
import { GET as claimKit } from '@/app/(site)/account/requests/[id]/claim/[claim]/kit/route';

// The store app's file links (REQ-094): the link names one path and the app's own session (encrypted, five minutes). The
// website's route for that path then does its usual permission check. An investor's PDF uses the kit's signed link.
export const dynamic = 'force-dynamic';
const no = () => new Response('This link has expired. Open the file again in the app.', { status: 403, headers: { 'cache-control': 'no-store' } });

export async function GET(req: Request): Promise<Response> {
  const link = await openFile(new URL(req.url).searchParams.get('x'), secret());
  if (!link) return no();
  const url = new URL(link.p, 'http://app.invalid'), inner = new Request(url), seg = url.pathname.split('/');
  const version = /^\/investor\/file\/([0-9a-f-]{36})$/.exec(url.pathname)?.[1];
  if (version) return fileGet(investorDeps(), inner, version);
  // no dot segments: the path that is checked must be the path that is read
  if (link.p.includes('..') || !FILE_PATHS.some((re) => re.test(link.p))) return no();
  const params = <T,>(v: T) => ({ params: Promise.resolve(v) });
  return inApp({ member: link.m, staff: null, investor: null, issued: null, ended: false }, async () => {
    if (seg[1] === 'media') return media(inner, params({ key: seg.slice(2) }));
    if (seg[2] === 'documents') return document(inner, params({ id: seg[3]! }));
    if (seg[2] === 'labels') return labels(inner);
    if (seg[2] === 'payouts') return statement();
    if (seg[2] === 'earnings') return earnings(inner);
    if (seg[2] === 'privacy') return privacyZip(inner, params({ id: seg[3]! }));
    if (seg[4] === 'calendar.ics') return calendar(inner, params({ id: seg[3]! }));
    return claimKit(inner, params({ id: seg[3]!, claim: seg[5]! }));
  });
}
