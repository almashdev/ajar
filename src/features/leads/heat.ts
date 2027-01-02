// The words for how hot a lead is (platform REQ-046). The heat itself, its reasons and the order come from the database
// (app.lead_heat_of), for the website, the phone app, "take the next lead" and the hub. A lead that is over has none.
export interface Heat { score: number; level: 'hot' | 'warm' | 'cool'; why: string[] }
const WORD: Record<Heat['level'], string> = { hot: 'Hot', warm: 'Warm', cool: 'Can wait' };
export const heatLine = (h: Heat): string => (h.why.length ? `${WORD[h.level]}: ${h.why.join(', ')}` : '');
