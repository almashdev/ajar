import { linkGet } from '@almash/kit/investor';
import { investorDeps } from '@/server/investor';

// The emailed sign-in link: used once, then a 14-day session cookie (kit investor).
export const dynamic = 'force-dynamic';
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  return linkGet(investorDeps(), (await params).token);
}
