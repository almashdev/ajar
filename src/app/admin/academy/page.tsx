import '@almash/kit/learn/learn.css';
import { AcademySetup } from '@almash/kit/learn/ui';
import { requireAdmin } from '@/server/staff';
import { learn, LEARN } from '@/features/learn/server';
import { learnSetup } from '@/features/learn/actions';

export const metadata = { title: 'Academy setup' };
export default async function AcademySetupPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const staff = await requireAdmin(LEARN.setup);
  const sp = await searchParams;
  return <AcademySetup data={await learn.admin(staff.id)} action={learnSetup} error={sp.error} saved={sp.saved === '1'} home={LEARN.academy} />;
}
