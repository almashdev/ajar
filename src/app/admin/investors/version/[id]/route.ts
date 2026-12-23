import { adminVersionGet } from '@almash/kit/investor';
import { investorDeps, requireInvestorAdmin } from '@/server/investor';
import { fileStaff } from '@/server/mobile-views/staff/files';

// Any version of a library document, for an Admin: a 5-minute signed link (or the deck's own link).
export const dynamic = 'force-dynamic';
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  // the app's signed link (REQ-094), else the Admin's web session
  const app = new URL(req.url).searchParams.has('sig') ? await fileStaff(req) : null;
  if (app && app.role !== 'admin') return new Response('Not found', { status: 404 });
  return adminVersionGet(investorDeps(), app?.id ?? (await requireInvestorAdmin()), (await params).id);
}
