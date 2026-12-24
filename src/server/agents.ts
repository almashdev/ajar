import 'server-only';
import { DbError } from '@almash/kit/src/db/repo.ts';
import type { AgentOverview } from '@almash/kit/agents';
import { repo } from '@/lib/db/repo';

// The Agents page (REQ-050): one read and one write, as the signed-in person. The database checks what each person may do.
export const agentOverview = async (staffId: string): Promise<AgentOverview> =>
  (await repo()).rpc<AgentOverview>('agent_overview', { p_staff: staffId }, { schema: 'app', context: { agents: 'overview' } });
/** Null when it worked, else the words to show. */
export async function agentDesk(staffId: string, action: string, p: Record<string, unknown>): Promise<string | null> {
  try { await (await repo()).rpc('agent_desk_do', { p_staff: staffId, p_action: action, p }, { schema: 'app', context: { agents: action } }); return null; } catch (e) {
    if (e instanceof DbError) return e.message;
    return 'That did not work. Try again.';
  }
}
