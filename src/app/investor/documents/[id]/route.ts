import { documentGet } from '@almash/kit/investor';
import { investorDeps } from '@/server/investor';

// A library document: the database checks the investor's session, then a 5-minute signed link (or the deck's link).
export const dynamic = 'force-dynamic';
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return documentGet(investorDeps(), req, (await params).id);
}
