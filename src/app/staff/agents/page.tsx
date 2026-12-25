import { AgentsPage } from '@/features/agents/AgentsPage';
import { agentsStaff } from '@/server/actions/agents';
import { requireStaff } from '@/server/staff';

export const metadata = { title: 'Agents', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';
export default async function Page({ searchParams }: { searchParams: Promise<{ ok?: string; m?: string }> }) {
  const me = await requireStaff('/staff/agents');
  return <AgentsPage staffId={me.id} act={agentsStaff} sp={await searchParams} />;
}
