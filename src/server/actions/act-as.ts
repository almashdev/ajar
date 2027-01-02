'use server';
import { cookies } from 'next/headers';
import { randomToken, sha256 } from '@almash/kit/src/auth/crypto.ts';
import { api, said } from '@/lib/db/repo';
import { appUrl } from '@/lib/env';
import { VIEW_MARK } from '@/lib/view-mark';
import { ACT_AS_COOKIE, dropActAs } from '@/server/account';
import { asStaff, currentStaff } from '@/server/staff';
import type { Result } from '@/features/forms/Form';

// An Admin opens a member's account to help (YP-16): only an Admin, with a reason, for a short window, with a banner
// on every page. The database audits every call with the Admin as the actor and refuses money, payouts and passwords.
// Or only looks (mode view, REQ-150): a shorter window in which the database refuses every change, whatever page asks for it.
export async function startActAs(fd: FormData): Promise<Result> {
  const s = await currentStaff();
  if (!s || s.role !== 'admin') return { ok: false, message: 'Only an Admin can open a member\'s account.' };
  const view = fd.get('mode') === 'view', token = `${view ? VIEW_MARK : ''}${randomToken(32)}`;
  try {
    const r = await asStaff<{ minutes: number }>('admin_do', 'act_as_start', { account_id: String(fd.get('account_id') ?? ''), reason: String(fd.get('reason') ?? ''), token_hash: sha256(token), mode: view ? 'view' : 'act' });
    (await cookies()).set(ACT_AS_COOKIE(), token, { httpOnly: true, secure: appUrl().startsWith('https://'), sameSite: 'strict', path: '/', maxAge: r.minutes * 60 });
    return { ok: true, go: '/account' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
export async function endActAs(): Promise<Result> {
  const jar = await cookies();
  const t = jar.get(ACT_AS_COOKIE())?.value;
  if (t) await api('act_as_end', { token_hash: sha256(t) }).catch(() => null);
  await dropActAs();
  return { ok: true, go: '/staff/accounts' };
}
