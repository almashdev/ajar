import { requireStaff, asStaff } from '@/server/staff';
import { Shell, type Overview } from '@/features/staff/ui';

export const metadata = { title: 'Ajar staff', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';
export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const staff = await requireStaff('/staff');
  const o = await asStaff<Overview>('staff_read', 'overview');
  return <Shell staff={staff} o={o}>{children}</Shell>;
}
