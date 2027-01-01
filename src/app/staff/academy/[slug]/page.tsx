import '@almash/kit/learn/learn.css';
import { learnError, type StudySection } from '@almash/kit/learn';
import { LearnNotice, StudyView } from '@almash/kit/learn/ui';
import { requireStaff } from '@/server/staff';
import { learn, LEARN } from '@/features/learn/server';
import { learnQuiz, learnSeen } from '@/features/learn/actions';

export const metadata = { title: 'Academy' };
export default async function AcademySectionPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string }> }) {
  const staff = await requireStaff(LEARN.academy);
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  let section: StudySection | null = null; let refused: string | null = null;
  try { section = await learn.section(staff.id, slug); } catch (e) { refused = learnError(e); }
  if (!section) return <div className="lr"><p><a href={LEARN.academy}>Academy</a></p><h1 className="lr-h1">Not open yet</h1><LearnNotice error={refused} /></div>;
  return <StudyView section={section} base={LEARN.academy} quiz={learnQuiz} seen={learnSeen} error={sp.error} />;
}
