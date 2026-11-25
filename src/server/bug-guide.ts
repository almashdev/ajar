import 'server-only';
import { repo } from '@/lib/db/repo';

// Report a bug and Guide me (0082): the kit's functions, called by name with the signed-in person's id (never one from the
// browser). Refusals come back in the database's words.
export async function kitCall<T>(fn: 'bug_report_create' | 'bug_reports_read' | 'bug_report_update' | 'guide_me_state' | 'guide_me_do', args: Record<string, unknown>): Promise<T> {
  return (await repo()).rpc<T>(fn, args, { schema: 'app', context: { kit: fn } });
}
