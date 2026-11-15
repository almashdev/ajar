// Rent plus sell (YP-36): what an order's state means to each side and what they can do next. The database decides;
// this only picks the words and buttons to show.
export type SaleStatus = 'open' | 'paid' | 'handed_over' | 'return_asked' | 'returned' | 'closed' | 'cancelled' | 'expired';
export type SaleAction = 'handed' | 'return' | 'received' | 'cancel' | 'message';
export interface SaleState { status: SaleStatus; final_sale: boolean; return_until: string | null; paid_at: string | null }

export const SALE_WORDS: Record<SaleStatus, string> = { open: 'Waiting for payment', paid: 'Paid, waiting for handover', handed_over: 'Handed over', return_asked: 'Return asked',
  returned: 'Returned and refunded', closed: 'Complete', cancelled: 'Cancelled and refunded', expired: 'Not paid' };

/** The buttons a side sees. The buyer's cancel shows only after the handover days; the return only inside the window. */
export function saleActions(o: SaleState, side: 'buyer' | 'seller', handoverDays: number, now = new Date()): SaleAction[] {
  const out: SaleAction[] = [];
  const live = ['paid', 'handed_over', 'return_asked'].includes(o.status);
  if (side === 'seller' && o.status === 'paid') out.push('handed', 'cancel');
  if (side === 'seller' && o.status === 'return_asked') out.push('received');
  if (side === 'buyer' && o.status === 'paid' && o.paid_at && now.getTime() > new Date(o.paid_at).getTime() + handoverDays * 86_400_000) out.push('cancel');
  if (side === 'buyer' && o.status === 'handed_over' && !o.final_sale && o.return_until && now < new Date(o.return_until)) out.push('return');
  if (live) out.push('message');
  return out;
}
