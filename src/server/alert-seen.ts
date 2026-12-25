import 'server-only';
import { repo } from '@/lib/db/repo';

/** Reads this person's own alerts: the ones they opened, or those that point at the page they are on (migration 0190). Returns how
 *  many became read; a failure reads none and never stops a page. */
export const alertSeen = async (staffId: string, ids: string[], path: string): Promise<number> =>
  (await repo()).rpc<number>('alert_seen', { p_staff: staffId, p_ids: ids, p_path: path }, { schema: 'app' }).catch(() => 0);
