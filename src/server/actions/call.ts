'use server';
import { requestHubCall } from '@almash/kit/src/comms/hub-call.ts';
import { said } from '@/lib/db/repo';
import { env } from '@/lib/env';
import { sayPhone } from '@/lib/format';
import { asStaff, requireStaff } from '@/server/staff';
import type { Result } from '@/features/forms/Form';

const KINDS = ['lead', 'account', 'request', 'ask'];
const target = (fd: FormData) => { const g = (k: string) => String(fd.get(k) ?? ''), t = { kind: g('kind'), id: g('id'), side: g('side') }; return KINDS.includes(t.kind) && /^[0-9a-f-]{36}$/.test(t.id) ? t : null; };
/** Shows one customer's number to a role that sees only its end. The database logs who asked and counts them for the day. */
export async function showNumber(fd: FormData): Promise<Result> {
  await requireStaff();
  const t = target(fd);
  if (!t) return { ok: false, message: 'There is no number to show.' };
  try { return { ok: true, message: `${sayPhone((await asStaff<{ phone: string }>('staff_do', 'phone_show', t)).phone)}. This is in the log with your name.` }; }
  catch (e) { return { ok: false, message: said(e) }; }
}
// Call on the shared line (kit 0.1.4, ported from the reference platform's release 44 browser calls): the call is placed
// in the hub portal's browser phone with the shared number, never the staff member's own. The number is read here by id
// for the person asking (Sales only reach their own leads); the hub answers with a one-time page for that person.
export async function callOnSharedLine(fd: FormData): Promise<Result> {
  const s = await requireStaff();
  const who = target(fd);
  if (!who) return { ok: false, message: 'Nothing to call.' };
  let t: { phone: string; name: string | null; about: { kind: string; id: string } };
  try { t = await asStaff('staff_read', 'call_target', who); } catch (e) { return { ok: false, message: said(e) }; }
  const base = env('HUB_INTERNAL_URL'), keyId = env('BIZ_TO_HUB_KEY_ID'), secret = env('BIZ_TO_HUB_KEY_SECRET');
  const r = await requestHubCall(base && keyId && secret ? { base, keyId, secret } : null, { to: t.phone, staffId: s.id, about: t.about, name: t.name });
  if (!r.ok) return { ok: false, message: r.message };
  return { ok: true, message: 'Opening the call in the hub.', go: r.url };
}
