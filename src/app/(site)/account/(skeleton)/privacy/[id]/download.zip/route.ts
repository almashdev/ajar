import { api } from '@/lib/db/repo';
import { sha256 } from '@almash/kit/src/auth/crypto.ts';
import { currentAccount } from '@/server/account';
import { zip } from '@/lib/zip';

// The privacy export (YP-19): only the signed-in member, only with the token from their email, only inside its days.
export const dynamic = 'force-dynamic';
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const a = await currentAccount();
  const t = new URL(req.url).searchParams.get('t') ?? '';
  if (!a || a.acting || !t) return new Response('Sign in with the account that asked, then open the link from the email again.', { status: 403 });
  try {
    const x = await api<Record<string, unknown>>('privacy_download', { account_id: a.id, id: (await params).id, token_sha256: sha256(t) });
    const files = Object.entries(x).filter(([k]) => k !== 'made_at').map(([k, v]) => ({ name: `${k}.json`, data: JSON.stringify(v, null, 2) }));
    files.unshift({ name: 'README.txt', data: `Your data from Ajar, made ${String(x.made_at)}.\nEach file is one part of your account. Other people are named only by their role.\n` });
    return new Response(Buffer.from(zip(files)), { headers: { 'content-type': 'application/zip', 'content-disposition': 'attachment; filename="ajar-my-data.zip"', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
  } catch { return new Response('This link has expired or is not yours. Ask for a new copy from your privacy page.', { status: 410 }); }
}
