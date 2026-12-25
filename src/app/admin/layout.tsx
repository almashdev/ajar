import { headers } from 'next/headers';
import { requireAdmin, asStaff } from '@/server/staff';
import { Shell, type Overview } from '@/features/staff/ui';

export const metadata = { title: 'Ajar admin', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const staff = await requireAdmin((await headers()).get('x-path') ?? '/admin');
  const o = await asStaff<Overview>('staff_read', 'overview');
  return <Shell staff={staff} o={o}>{children}</Shell>;
}
