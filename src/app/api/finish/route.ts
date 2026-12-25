import { currentAccount } from '@/server/account';
import { finishVisit, saveCheck, sendId } from '@/server/handover';
import { failed, once, uploadKey } from '@/server/uploads';

// A pickup or return check, a check-in visit or an ID that was finished while its photos were still on their way (0191): the
// queue sends the form once every photo is in. The same database call as the button on the page, which refuses it without them.
export const dynamic = 'force-dynamic';
const SAVES = { check: saveCheck, checkin: finishVisit, id: sendId };
export async function POST(req: Request) {
  const a = await currentAccount();
  if (!a) return Response.json({ ok: false, message: 'Sign in to continue.' }, { status: 401 });
  const fd = await req.formData().catch(() => null), what = String(fd?.get('what') ?? ''), key = uploadKey(req.headers);
  if (!fd || !Object.hasOwn(SAVES, what)) return Response.json({ ok: false, message: 'That is not available.' }, { status: 400 });
  try {
    await once(a.id, `finish-${what}`, key, async () => { await SAVES[what as keyof typeof SAVES](a, fd); return {}; });
    return Response.json({ ok: true });
  } catch (e) { return failed(e, key, 'That did not save. Try again.'); }
}
