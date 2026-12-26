import { signDocs } from '@/server/sign-docs';
import { fileStaff } from '@/server/mobile-views/staff/files';
import { currentStaff } from '@/server/staff';

// One document to sign: GET the PDF (?what=signed; the store app opens it with a link of five minutes), POST save, send, remind,
// link, withdraw, reopen and copy.
export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };
export const GET = async (req: Request, ctx: Ctx) => signDocs.staffDoc(req, await fileStaff(req), (await ctx.params).id);
export const POST = async (req: Request, ctx: Ctx) => signDocs.staffDoc(req, await currentStaff(), (await ctx.params).id);
