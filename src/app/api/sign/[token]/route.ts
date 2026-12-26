import { signDocs } from '@/server/sign-docs';

// The private link of one signer: GET the PDF, POST that they saw it, or their answers and signature.
export const dynamic = 'force-dynamic';
export const GET = async (req: Request, ctx: { params: Promise<{ token: string }> }) => signDocs.signer(req, (await ctx.params).token);
export const POST = GET;
