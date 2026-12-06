import { verificationFile } from '@almash/kit/src/seo/verification.ts';

// The Search Console and Bing verification files: next.config rewrites /google<token>.html and /BingSiteAuth.xml here.
// Set GOOGLE_VERIFICATION_FILE (the file name Google gives) or BING_SITE_AUTH on the server; any other name is a 404.
export const dynamic = 'force-dynamic';
export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  return verificationFile(`/${(await params).file}`, process.env) ?? new Response('Not found', { status: 404 });
}
