import '@almash/kit/agents/agents.css';
import { AgentsPanel } from '@almash/kit/agents/view';
import { agentOverview } from '@/server/agents';

// The Agents page (REQ-050), the same for Admin and for staff: staff ask the agent of their role, an Admin sees every agent and
// switches it on or off.
export async function AgentsPage({ staffId, act, sp }: { staffId: string; act: (fd: FormData) => Promise<void>; sp: { ok?: string; m?: string } }) {
  return (<>
    <h1>Agents</h1>
    <AgentsPanel d={await agentOverview(staffId)} act={act} notice={sp.m ? { text: sp.m.slice(0, 300), bad: sp.ok !== '1' } : null} />
  </>);
}
