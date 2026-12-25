import { appUrl } from '@/lib/env';

// The address of sign-in links in emails sent before 0154. The link is used on the page, by its button.
export const dynamic = 'force-dynamic';
export function GET(req: Request) {
  return Response.redirect(`${appUrl()}/sign-in/link?token=${encodeURIComponent((new URL(req.url).searchParams.get('token') ?? '').slice(0, 200))}`, 303);
}
