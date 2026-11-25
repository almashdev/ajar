import { adminVersionGet } from '@almash/kit/investor';
import { investorDeps, requireInvestorAdmin } from '@/server/investor';

// Any version of a library document, for an Admin: a 5-minute signed link (or the deck's own link).
export const dynamic = 'force-dynamic';
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return adminVersionGet(investorDeps(), await requireInvestorAdmin(), (await params).id);
}
