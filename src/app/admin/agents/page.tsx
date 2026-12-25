import { AgentsPage } from '@/features/agents/AgentsPage';
import { agentsAdmin } from '@/server/actions/agents';
import { requireAdmin } from '@/server/staff';

export const metadata = { title: 'Agents', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';
export default async function Page({ searchParams }: { searchParams: Promise<{ ok?: string; m?: string }> }) {
  const me = await requireAdmin('/admin/agents');
  return <AgentsPage staffId={me.id} act={agentsAdmin} sp={await searchParams} />;
}
