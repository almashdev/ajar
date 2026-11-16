'use server';
import { api, said } from '@/lib/db/repo';
import { currentAccount } from '@/server/account';
import type { Result } from '@/features/forms/Form';

// ID checks: the renter sends the uploaded ID for a check. The database decides what is missing.
export async function idSubmit(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  if (a.acting) return { ok: false, message: 'ID checks are read-only while you act as a member.' };
  try {
    await api('id_submit', { account_id: a.id, doc_kind: String(fd.get('doc_kind') ?? ''), expires_on: String(fd.get('expires_on') ?? '').slice(0, 10) });
    return { ok: true, message: 'Sent. We check IDs within a few hours and email you.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
