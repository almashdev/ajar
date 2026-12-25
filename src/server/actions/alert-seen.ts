'use server';
import { currentStaff } from '@/server/staff';
import { alertSeen } from '@/server/alert-seen';

/** The website's side of alertSeen: the signed-in person's own alerts, by id or by the page in front of them. */
export async function seeAlerts(ids: string[], path: string): Promise<number> {
  const s = await currentStaff();
  if (!s) return 0;
  return alertSeen(s.id, ids.filter((x) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 200), String(path).slice(0, 400));
}
