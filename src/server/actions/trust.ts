'use server';
import { api, said } from '@/lib/db/repo';
import { currentAccount } from '@/server/account';
import { sendAll } from '@/server/mail';
import type { Result } from '@/features/forms/Form';

type Notices = { notices: Array<{ code: string; to: string[]; data: Record<string, unknown> }> };
const SIGN_IN: Result = { ok: false, message: 'Sign in to continue.' };

// Privacy requests (YP-19): a copy of my data, or deletion. Never while a team member acts as the member.
export async function privacyAsk(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  if (a.acting) return { ok: false, message: 'Only the member can ask for this, not a team member acting for them.' };
  try {
    const kind = String(fd.get('kind') ?? '');
    const r = await api<Notices>('privacy_ask', { account_id: a.id, kind, note: String(fd.get('note') ?? '') });
    await sendAll(r.notices);
    return { ok: true, message: kind === 'export' ? 'Asked. We email you a download link, usually well before the 30 days are up.' : 'Asked. We email you when your account is deleted.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
export async function privacyWithdraw(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  try { await api('privacy_withdraw', { account_id: a.id, id: String(fd.get('id') ?? '') }); return { ok: true, message: 'Withdrawn. Nothing changes on your account.' }; } catch (e) { return { ok: false, message: said(e) }; }
}
// Saved listings (YP-22)
export async function toggleSaved(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: true, go: `/sign-in?next=${encodeURIComponent(`/listing/${String(fd.get('slug') ?? '')}`)}` };
  try {
    const r = await api<{ saved: boolean }>('saved_toggle', { account_id: a.id, slug: String(fd.get('slug') ?? '') });
    return { ok: true, message: r.saved ? 'Saved. Find it under Saved on your account.' : 'Removed from your saved listings.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
export async function savedAlerts(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  try {
    const on = fd.get('on') === 'true';
    await api('saved_alerts', { account_id: a.id, on });
    return { ok: true, message: on ? 'On. We email you when a saved listing drops its price or is back to rent.' : 'Off. Your saved listings stay here.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
