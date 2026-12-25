'use server';
import { api, said } from '@/lib/db/repo';
import { currentAccount, withinLimit } from '@/server/account';
import { sendAll } from '@/server/mail';
import type { Result } from '@/features/forms/Form';

// Questions on a listing (REQ-122): a member asks, the lister answers or takes the question away. The database decides who may.
type Notices = Array<{ code: string; to: string[]; data: Record<string, unknown> }>;
export async function askListing(fd: FormData): Promise<Result> {
  const a = await currentAccount(), slug = String(fd.get('slug') ?? '').slice(0, 120);
  if (!a) return { ok: true, go: `/sign-in?next=${encodeURIComponent(`/listing/${slug}#questions`)}` };
  if (!(await withinLimit('listing-question', 10, '1 hour', a.id))) return { ok: false, message: 'That is a lot of questions. Wait a while and try again.' };
  try {
    const r = await api<{ notices: Notices }>('question_ask', { account_id: a.id, slug, body: String(fd.get('body') ?? '').slice(0, 600) });
    await sendAll(r.notices);
    return { ok: true, message: 'Sent. We email you the answer, and it stands here for everyone.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
export async function answerQuestion(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  const hide = fd.get('action') === 'hide';
  try {
    const r = await api<{ notices: Notices }>('question_answer', { account_id: a.id, id: String(fd.get('question_id') ?? ''), action: hide ? 'hide' : 'answer', answer: String(fd.get('answer') ?? '').slice(0, 1100) });
    await sendAll(r.notices);
    return { ok: true, message: hide ? 'Taken away. Nobody sees it any more.' : 'Saved. The answer stands on your listing.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
