'use server';
import { api, said } from '@/lib/db/repo';
import { currentAccount } from '@/server/account';
import type { Result } from '@/features/forms/Form';

// A member's own settings: which notices come by which channel and when, the one-click terms notice, the birthday.
const SIGN_IN: Result = { ok: false, message: 'Sign in to continue.' };
export async function notifySave(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  // unticked boxes are not sent, so every type the form showed is read: a missing box is "off"
  const types: Record<string, { email: boolean; push: boolean; text: boolean }> = {};
  for (const code of fd.getAll('type').map(String)) if (/^[a-z]{3,20}$/.test(code)) types[code] = { email: fd.get(`${code}_email`) === 'on', push: fd.get(`${code}_push`) === 'on', text: fd.get(`${code}_text`) === 'on' };
  try {
    await api('notify_prefs_save', { account_id: a.id, types, frequency: String(fd.get('frequency') ?? 'instant'), quiet_on: fd.get('quiet_on') === 'on', quiet_from: String(fd.get('quiet_from') ?? ''), quiet_until: String(fd.get('quiet_until') ?? '') });
    return { ok: true, message: 'Saved. Receipts, charges, bookings, agreements and security notices always come at once.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
export async function termsAck(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  if (a.acting) return { ok: false, message: 'Only the member can confirm this, not a team member acting for them.' };
  try { await api('terms_ack', { account_id: a.id, id: Number(fd.get('id')) }); return { ok: true }; } catch (e) { return { ok: false, message: said(e) }; }
}
export async function birthdaySet(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return SIGN_IN;
  try { await api('birthday_set', { account_id: a.id, month: String(fd.get('month') ?? ''), day: String(fd.get('day') ?? '') }); return { ok: true, message: 'Saved. Your birthday credit arrives on the day.' }; } catch (e) { return { ok: false, message: said(e) }; }
}
