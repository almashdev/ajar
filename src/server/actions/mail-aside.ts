'use server';
import { passMailOn } from '@almash/kit/mail-in';
import { Refusal } from '@/lib/db/repo';
import { asStaff, currentStaff } from '@/server/staff';

/** "This is a customer" (0281): an email that was set aside goes on as if it had just come in. The database checks the role and does it once. The page
 *  is not read again: the row would go, and with it the link to the conversation. */
export async function mailCustomer(id: string): Promise<{ ok: boolean; message?: string; url?: string }> {
  if (!(await currentStaff())) return { ok: false, message: 'Your session ended. Sign in again from the hub.' };
  try {
    const lead = await passMailOn((p) => asStaff('staff_do', 'mail_customer', p), String(id));
    return { ok: true, url: `/staff/inbox?c=lead:${lead}` };
  } catch (e) {
    if (e instanceof Refusal) return { ok: false, message: e.message };
    throw e;
  }
}
