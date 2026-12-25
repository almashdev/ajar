'use server';
import { said } from '@/lib/db/repo';
import { currentAccount } from '@/server/account';
import { sendId } from '@/server/handover';
import type { Result } from '@/features/forms/Form';

// ID checks: the renter sends the uploaded ID for a check. The database decides what is missing.
export async function idSubmit(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try { return await sendId(a, fd); } catch (e) { return { ok: false, message: said(e) }; }
}
