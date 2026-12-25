import { day } from '../../lib/format.ts';

// Gift cards a member bought (0135), said the same way on the website and in the app.
export interface GiftCard { id: string; for: string; email: string; amount_cents: number; code: string; status: string; send_on: string; sent_at: string | null; used_at: string | null }
export interface GiftCards { on: boolean; balance_cents: number; bought: GiftCard[] }
export const giftState = (g: GiftCard) => g.status === 'used' ? `Used ${day(g.used_at)}` : g.status === 'voided' ? 'Cancelled' : g.sent_at ? `Sent ${day(g.sent_at)}, not used yet` : `Goes out ${day(g.send_on)}`;
