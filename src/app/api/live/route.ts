import { cookies } from 'next/headers';
import { api } from '@/lib/db/repo';
import { sha256 } from '@almash/kit/src/auth/crypto.ts';
import { ACT_AS_COOKIE, currentAccount, SESSION_COOKIE } from '@/server/account';

// "Anything new?" from an open account page: one short key (app.api_live_key), which changes when something of this member does. It says
// nothing else. An answer serves every tab and visit of one session for 4 seconds, so twelve at once are one look in the database.
export const dynamic = 'force-dynamic';
const KEEP_MS = 4_000, MOST = 2_000;
const seen = new Map<string, { at: number; key: Promise<string | null> }>();
async function read(): Promise<string | null> {
  const a = await currentAccount();
  return a ? api<string>('live_key', { id: a.id }) : null;
}
export async function GET() {
  const jar = await cookies(), own = jar.get(SESSION_COOKIE())?.value ?? '', acting = jar.get(ACT_AS_COOKIE())?.value ?? '';
  const say = (key: string | null, status = key ? 200 : 401) => Response.json(key ? { key } : { error: 'Sign in to continue.' }, { status, headers: { 'cache-control': 'private, no-store' } });
  if (!own && !acting) return say(null);
  const who = sha256(`${own}|${acting}`), now = Date.now();
  let hit = seen.get(who);
  if (!hit || now - hit.at > KEEP_MS) {
    if (seen.size >= MOST) for (const [k, v] of seen) if (now - v.at > KEEP_MS || seen.size >= MOST) seen.delete(k);
    hit = { at: now, key: read() };
    seen.set(who, hit);
    hit.key.catch(() => { if (seen.get(who) === hit) seen.delete(who); });
  }
  try { return say(await hit.key); } catch { return Response.json({ error: 'Try again in a moment.' }, { status: 503, headers: { 'cache-control': 'no-store' } }); }
}
