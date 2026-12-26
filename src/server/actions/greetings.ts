'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { greetingForm } from '@almash/kit/greetings/model';
import { asStaff } from '@/server/staff';

// REQ-132: an Admin changes the holiday greetings or their gift. The door checks the Admin and writes the audit log.
export async function saveGreeting(fd: FormData): Promise<void> {
  let said = 'saved';
  try {
    const p = greetingForm(fd);
    if (Number(p.discount_bps ?? 0) % 100) said = 'percent';
    else await asStaff('admin_do', 'greeting_save', p);
  } catch { said = 'check'; }
  revalidatePath('/staff/promos');
  redirect(`/staff/promos?view=greetings&said=${said}`);
}
