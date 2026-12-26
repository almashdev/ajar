'use server';
import { redirect } from 'next/navigation';
import { deskAction } from '@almash/kit/agents';
import { agentDesk } from '@/server/agents';
import { requireAdmin, requireStaff } from '@/server/staff';

const DONE: Record<string, string> = { ask: 'Asked. The answer shows below when it is ready.', cancel: 'Cancelled.', retry: 'It runs again.', undo: 'Put back.', switch: 'Saved.', note: 'Saved.' };
async function run(path: '/admin/agents' | '/staff/agents', staffId: string, fd: FormData): Promise<never> {
  const a = deskAction(fd);
  const error = a ? await agentDesk(staffId, a.action, a.p) : 'That action is not available.';
  redirect(`${path}?ok=${error === null ? 1 : 0}&m=${encodeURIComponent(error ?? DONE[a!.action] ?? 'Saved.')}`);
}
export async function agentsAdmin(fd: FormData): Promise<void> { await run('/admin/agents', (await requireAdmin('/admin/agents')).id, fd); }
export async function agentsStaff(fd: FormData): Promise<void> { await run('/staff/agents', (await requireStaff('/staff/agents')).id, fd); }
