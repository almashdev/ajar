'use server';
import { verifyTurnstile } from '@almash/kit/src/security/turnstile.ts';
import { api, said } from '@/lib/db/repo';
import { env, isProd } from '@/lib/env';
import { plural } from '@/lib/format';
import { currentAccount, withinLimit } from '@/server/account';
import { appCall } from '@/server/app-context';
import { sendAll } from '@/server/mail';
import type { Result } from '@/features/forms/Form';

// Wanted requests and the "is this your business?" note. Both are public forms: honeypot, robot check and a rate limit.
// Neither makes a lead, so nobody is added to a marketing list, and neither writes to a shop.
type Notices = Array<{ code: string; to: string[]; data: Record<string, unknown> }>;
const str = (fd: FormData, k: string, max = 200) => String(fd.get(k) ?? '').trim().slice(0, max);
const human = async (fd: FormData) => appCall() || verifyTurnstile({ secret: env('TURNSTILE_SECRET'), token: str(fd, 'cf-turnstile-response', 4000), allowMissingSecret: !isProd() });
/** The title goes into an email: a link in it would let a stranger send one in Ajar's name. */
const WEB_ADDRESS = /(?:https?:|www\.|\/\/)|[a-z0-9-]+\.(?:com|net|org|ca|io|co|info|biz|xyz|top|site|online|shop|app|link|me|ru|cn|us|uk|click|live|store)\b/i;
const ROBOT: Result = { ok: false, message: 'Please confirm you are not a robot and try again.' };

export async function wantedCreate(fd: FormData): Promise<Result> {
  const thanks = 'Saved. We email you when a match is listed.';
  if (str(fd, 'website')) return { ok: true, message: thanks };
  const a = await currentAccount();
  if (!a && appCall()) return { ok: false, message: 'Sign in first, then send your request.' }; // no robot check in the app: only a checked address gets email
  if (!a && !(await human(fd))) return ROBOT;
  if (!(await withinLimit('wanted', 10, '1 hour', a?.id))) return { ok: false, message: 'That is a lot of requests. Wait a while and try again.' };
  const missing = [...(str(fd, 'title') ? [] : ['What you need']), ...(str(fd, 'start') ? [] : ['First day']), ...(a || str(fd, 'email') ? [] : ['Your email'])];
  if (missing.length) return { ok: false, missing };
  if (WEB_ADDRESS.test(`${str(fd, 'title', 90)} ${str(fd, 'details', 2000)}`)) return { ok: false, message: 'Leave out web addresses. Describe the item in words.' };
  try {
    const r = await api<{ number: string; found: number; asked: number; notices: Notices }>('wanted_create', { ...(a ? { account_id: a.id } : { email: str(fd, 'email') }), title: str(fd, 'title', 90), details: str(fd, 'details', 2000), category_id: str(fd, 'category_id', 60),
      place_id: str(fd, 'place_id', 60), item_slug: str(fd, 'item_slug', 120), start: str(fd, 'start', 10), end: str(fd, 'end', 10), budget: str(fd, 'budget', 12), quantity: str(fd, 'quantity', 4) });
    await sendAll(r.notices);
    return { ok: true, message: `${thanks}${r.found ? ` ${r.found === 1 ? 'One listing already fits' : `${r.found} listings already fit`}: see the email we sent you.` : ''}${r.asked ? ` We also asked ${plural(r.asked, 'lister')} nearby for a price.` : ''}` };
  } catch (e) { return { ok: false, message: said(e) }; }
}

/** The stop link of a wanted email, and its undo. */
export async function wantedStop(fd: FormData): Promise<Result> {
  if (!(await withinLimit('wanted-stop', 30, '1 hour'))) return { ok: false, message: 'Too many tries. Wait a few minutes.' };
  const start = fd.get('do') === 'start';
  try {
    const r = await api<{ status: string; notices: Notices } | null>('wanted_stop', { key: str(fd, 'key', 40), do: start ? 'start' : 'stop' });
    if (!r) return { ok: false, message: 'This link is not valid.' };
    await sendAll(r.notices);
    return { ok: true, message: r.status === 'open' ? 'We watch for it again.' : 'Stopped. You get no more email about this request.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}

/** "Is this your business?": a note and a To do for Support. Nothing is sent to the shop. */
export async function shopNote(fd: FormData): Promise<Result> {
  const thanks = 'Thanks. A person on our team checks this and answers you by email.';
  if (str(fd, 'website')) return { ok: true, message: thanks };
  if (!(await human(fd))) return ROBOT;
  if (!(await withinLimit('shop-note', 5, '1 hour'))) return { ok: false, message: 'Too many messages from here. Wait a while and try again.' };
  try {
    await api('shop_note_create', { slug: str(fd, 'slug', 90), kind: str(fd, 'kind', 10), name: str(fd, 'name', 80), email: str(fd, 'email'), message: str(fd, 'message', 2000) });
    return { ok: true, message: thanks };
  } catch (e) { return { ok: false, message: said(e) }; }
}
