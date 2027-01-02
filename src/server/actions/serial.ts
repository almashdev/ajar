'use server';
import { api, said } from '@/lib/db/repo';
import { currentAccount } from '@/server/account';
import type { Result } from '@/features/forms/Form';

// A serial number on the lister's own item, and on a pickup or return check (0292). The database cleans it, compares it and decides.
const s = (fd: FormData, k: string) => String(fd.get(k) ?? '');
export async function unitSerial(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try {
    const r = await api<{ serial: string | null }>('unit_serial_set', { account_id: a.id, code: s(fd, 'code'), serial: s(fd, 'serial'), read: s(fd, 'read') });
    return { ok: true, message: r.serial ? `Saved: ${r.serial}. Only you see it here. At a pickup or a return we say if the number read there is the same.` : 'The number is taken off.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
export async function handoverSerial(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try {
    const r = await api<{ serial: string | null }>('handover_serial_set', { account_id: a.id, id: s(fd, 'id'), stage: s(fd, 'stage'), serial: s(fd, 'serial'), read: s(fd, 'read') });
    return { ok: true, message: r.serial ? `Saved: ${r.serial}.` : 'The number is taken off.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
