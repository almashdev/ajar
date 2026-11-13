'use server';
import { api, said } from '@/lib/db/repo';
import { currentAccount } from '@/server/account';
import { currentStaff } from '@/server/staff';
import { sendEmail } from '@/server/mail';
import type { Result } from '@/features/forms/Form';

// Phone alerts in the store app, and the account deletion request the stores require. The person is always the
// signed-in one: a customer account, or a staff member (the app is one app for every role).
export interface PushState { role: 'customer' | 'staff'; all: string[]; topics: string[]; chosen: boolean; this_device: boolean; devices: Array<{ id: string; device: string; platform: string; created_at: string; last_sent_at: string | null; this: boolean }> }
async function who(): Promise<Record<string, string> | null> {
  const a = await currentAccount();
  if (a) return { account_id: a.id };
  const s = await currentStaff();
  return s ? { staff_id: s.id } : null;
}
export async function pushState(token?: string | null): Promise<PushState | null> {
  const w = await who();
  if (!w) return null;
  try { return await api<PushState>('push_state', { ...w, token: token ?? null }); } catch { return null; }
}
export async function registerPush(d: { token: string; platform: string; device: string }): Promise<{ ok: boolean; message?: string }> {
  const w = await who();
  if (!w) return { ok: false, message: 'Sign in to turn alerts on.' };
  try { await api('push_register', { ...w, token: String(d.token).slice(0, 4096), platform: d.platform, device: String(d.device).slice(0, 80) }); return { ok: true }; } catch (e) { return { ok: false, message: said(e) }; }
}
export async function unregisterPush(d: { token?: string | null; id?: string }): Promise<{ ok: boolean }> {
  const w = await who();
  if (!w) return { ok: false };
  try { await api('push_unregister', { ...w, token: d.token ?? null, id: d.id ?? null }); return { ok: true }; } catch { return { ok: false }; }
}
export async function setPushTopics(topics: string[]): Promise<{ ok: boolean; message?: string }> {
  const w = await who();
  if (!w) return { ok: false, message: 'Sign in to continue.' };
  try { await api('push_set_topics', { ...w, topics: topics.slice(0, 12) }); return { ok: true }; } catch (e) { return { ok: false, message: said(e) }; }
}
export async function testPush(): Promise<{ ok: boolean; n: number }> {
  const w = await who();
  if (!w) return { ok: false, n: 0 };
  try { const r = await api<{ n: number }>('push_test', w); return { ok: true, n: r.n }; } catch { return { ok: false, n: 0 }; }
}
/** Ask for the account to be deleted (the team does it within 30 days; open rentals finish first), or take that back. */
export async function accountDeletion(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try {
    if (fd.get('do') === 'withdraw') { await api('account_deletion_withdraw', { account_id: a.id }); return { ok: true, message: 'Your account stays as it is.' }; }
    const r = await api<{ new: boolean; email: string; first: string }>('account_deletion_request', { account_id: a.id, reason: String(fd.get('reason') ?? '') });
    if (r.new) await sendEmail('account_deletion_received', r.email, { first: r.first });
    return { ok: true, message: 'We got your request. Your account and personal details are deleted within 30 days; we email you when it is done.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
