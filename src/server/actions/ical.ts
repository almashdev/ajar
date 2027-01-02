'use server';
import { createHash, randomBytes } from 'node:crypto';
import { api, said } from '@/lib/db/repo';
import { appUrl } from '@/lib/env';
import { currentAccount } from '@/server/account';
import type { Result } from '@/features/forms/Form';

// Calendar sync for a listing (rows 66 and 68): the private feed link (shown once; only its hash is kept) and the
// other sites' calendars read every hour into blocks.
const f = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim().slice(0, 600);
export async function icalLink(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  const token = randomBytes(24).toString('base64url');
  try {
    await api('ical_link', { account_id: a.id, id: f(fd, 'id'), token_sha256: createHash('sha256').update(token).digest('hex') });
    return { ok: true, message: `Your calendar link (copy it now, it is shown once): ${appUrl()}/cal/${token}.ics` };
  } catch (e) { return { ok: false, message: said(e) }; }
}
export async function icalImportSave(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  const del = f(fd, 'action') === 'delete';
  try {
    await api('ical_import_save', { account_id: a.id, id: f(fd, 'id'), import_id: f(fd, 'import_id') || null, action: del ? 'delete' : null, url: f(fd, 'url'), name: f(fd, 'name').slice(0, 60) });
    return { ok: true, message: del ? 'Removed. Its busy days are available again.' : 'Added. We read it within the hour and block its busy days.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
