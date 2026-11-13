import { api } from '@/lib/db/repo';
import { appUrl } from '@/lib/env';
import { startSession, tokenHash } from '@/server/account';

// A sign-in link from an email: works once, then starts a session.
export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get('token') ?? '';
  try {
    const { account_id } = await api<{ account_id: string }>('token_use', { token_hash: tokenHash(token), kind: 'link' });
    await startSession(account_id);
    return Response.redirect(`${appUrl()}/account`, 303);
  } catch { return Response.redirect(`${appUrl()}/sign-in?e=link`, 303); }
}
