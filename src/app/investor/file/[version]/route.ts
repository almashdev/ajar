import { fileGet } from '@almash/kit/investor';
import { investorDeps } from '@/server/investor';

// The signed file link (5 minutes): the signature is checked before the database is asked. Nothing changes on GET.
export const dynamic = 'force-dynamic';
export async function GET(req: Request, { params }: { params: Promise<{ version: string }> }): Promise<Response> {
  return fileGet(investorDeps(), req, (await params).version);
}
