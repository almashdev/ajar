import '@almash/kit/learn/learn.css';
import { GuideBook } from '@almash/kit/learn/ui';
import { requireStaff } from '@/server/staff';
import { learn, LEARN } from '@/features/learn/server';

export const metadata = { title: 'Guide' };
export default async function GuidePage({ searchParams }: { searchParams: Promise<{ portal?: string }> }) {
  const staff = await requireStaff(LEARN.guide);
  const { portal } = await searchParams;
  return <GuideBook guides={await learn.guides(staff.id)} portal={portal} base={LEARN.guide} />;
}
