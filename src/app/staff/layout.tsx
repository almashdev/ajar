import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { gateAllows } from '@almash/kit/learn';
import { requireStaff, asStaff } from '@/server/staff';
import { learn, LEARN } from '@/features/learn/server';
import { Shell, type Overview } from '@/features/staff/ui';

export const metadata = { title: 'Ajar staff', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';
export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const staff = await requireStaff('/staff');
  // the academy gate (off unless an Admin turns it on): until their path is passed, only the academy and the guide open
  const path = (await headers()).get('x-path') ?? '/staff';
  if (!gateAllows(path, LEARN) && (await learn.gate(staff.id).catch(() => null))?.blocked) redirect(LEARN.academy);
  const o = await asStaff<Overview>('staff_read', 'overview');
  return <Shell staff={staff} o={o}>{children}</Shell>;
}
