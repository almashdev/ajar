// Leads hottest first, with the reason (platform REQ-046): who to call now, from what the lead itself says. Shared by the
// website and the phone app. A lead that is won, lost or closed has no heat, so those lists stay newest first.
export interface Warm { created_at: string; status: string; source: string; form: string; phone: string | null; message: string | null; follow_up_at: string | null; last_contact_at?: string | null }
export interface Heat { score: number; level: 'hot' | 'warm' | 'cool'; why: string[] }
export const HEAT_WORD: Record<Heat['level'], string> = { hot: 'Hot', warm: 'Warm', cool: 'Can wait' };
const HOUR = 3_600_000, DAY = 24 * HOUR, OPEN = ['new', 'contacted', 'qualified', 'quoted'];
export function heatOf(l: Warm, now: number): Heat {
  if (!OPEN.includes(l.status)) return { score: 0, level: 'cool', why: [] };
  const age = now - Date.parse(l.created_at), due = l.follow_up_at ? Date.parse(l.follow_up_at) - now : null, why: Array<[number, string]> = [];
  if (due !== null && due <= 0) why.push([40, 'Contact is due']);
  if (!l.last_contact_at) why.push(age < HOUR ? [35, 'Just came in'] : age < DAY ? [25, 'Came in today, no answer yet'] : [15, 'Nobody has answered yet']);
  if (l.source === 'missed_call') why.push([20, 'Called us']);
  else if (l.message && l.source !== 'unfinished_form' && l.source !== 'phone_box') why.push([10, 'Wrote to us']);
  if (l.phone) why.push([10, 'Left a phone number']);
  let score = why.reduce((n, [p]) => n + p, 0);
  if (l.last_contact_at && now - Date.parse(l.last_contact_at) < DAY && !(due !== null && due <= 0)) score -= 20;
  if (age > 14 * DAY) score -= 15;
  if (l.form === 'game') score -= 20;
  score = Math.max(0, score);
  return { score, level: score >= 45 ? 'hot' : score >= 25 ? 'warm' : 'cool', why: why.sort((a, b) => b[0] - a[0]).map(([, w]) => w) };
}
/** The list with the heat of each lead; hottest first unless another order was chosen (the database put them newest first). */
export function hottest<T extends Warm>(rows: T[], sort: string, now: number): Array<T & { heat: Heat }> {
  const all = rows.map((l) => ({ ...l, heat: heatOf(l, now) }));
  return sort ? all : all.sort((a, b) => b.heat.score - a.heat.score);
}
