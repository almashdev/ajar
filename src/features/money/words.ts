import { MONTHS } from '../listing/earnings.ts';

// The words and shapes of invoices to anyone, lister statements and expenses (0290). The website and the app read the same ones.
export interface InvoiceLine { text: string; qty: number; unit_cents: number; cents: number }
export interface Invoice { number: string; status: 'draft' | 'sent' | 'paid' | 'void'; to_name: string; to_company: string | null; to_address: string | null; lines: InvoiceLine[]; subtotal_cents: number; tax_bps: number; tax_cents: number; total_cents: number; deposit_cents: number; left_cents: number; deposit_at: string | null; rental: string | null;
  due_on: string; note: string | null; sent_at: string | null; paid_at: string | null; how: string | null; gst_number: string | null; overdue: boolean; reported: boolean }
export const INVOICE_STATE: Record<Invoice['status'], string> = { draft: 'Draft', sent: 'Waiting for payment', paid: 'Paid', void: 'Cancelled' };
export const invoiceState = (i: Pick<Invoice, 'status' | 'overdue'>): string => (i.overdue ? 'Late' : INVOICE_STATE[i.status]);

/** The lines under the total when a held deposit pays a part: one place for the website, the print and the app. */
export const depositLines = (i: Pick<Invoice, 'deposit_cents' | 'left_cents' | 'deposit_at' | 'rental' | 'status'>, money: (c: number) => string): Array<[string, string]> =>
  i.deposit_cents > 0 ? [[`${i.deposit_at ? 'Paid from the deposit' : 'From the held deposit'}${i.rental ? ` of rental ${i.rental}` : ''}`, `-${money(i.deposit_cents)}`], ...(i.status === 'void' ? [] : [['Left to pay (CAD)', money(i.left_cents)] as [string, string]])] : [];

export interface StatementLine { id: string; kind: 'rental' | 'sale' | 'tip' | 'fee' | 'payout'; ref: string; title: string; on_day: string; gross_cents: number; commission_cents: number; cents: number; correction: boolean }
export interface Statement { id: string; month: string; currency: string; status: 'draft' | 'sent'; carried_cents: number; net_cents: number; note: string | null; sent_at: string | null; lister: string; lines: StatementLine[]; waiting: Array<{ ref: string; title: string; cents: number; why: string }> }
/** '2026-12-01' as "December 2026". */
export const monthName = (iso: string): string => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
/** What a line says under its title: the number, and how the amount is made. */
export const lineWords = (l: StatementLine, money: (c: number) => string): string =>
  [l.title.includes(l.ref) ? '' : l.ref, l.correction ? 'Changed after the last statement' : '', l.commission_cents > 0 ? `${money(l.gross_cents)} less ${money(l.commission_cents)} commission` : ''].filter(Boolean).join(', ');
/** What the last line means. */
export const netWords = (cents: number): string => (cents < 0 ? 'Comes off your next earnings' : 'Still to be paid to you');

export interface ExpenseRow { id: string; number: string; spent_on: string; vendor: string; what: string; account: string; amount_cents: number; tax_cents: number; by_staff: boolean; staff: string | null; paid_back_on: string | null; has_receipt: boolean; voided: boolean }
export interface ExpensePlan { id: string; vendor: string; what: string; account: string; amount_cents: number; every: 'month' | 'year'; next_on: string; staff: string | null; due: boolean }
export interface Expenses { today: string; accounts: Array<{ code: string; name: string }>; staff: Array<{ id: string; name: string }>; month_cents: number; owed: Array<{ name: string; cents: number }>; no_receipt: number; plans: ExpensePlan[]; rows: ExpenseRow[] }
/** Who paid, and whether they have it back. */
export const paidBy = (e: Pick<ExpenseRow, 'by_staff' | 'staff' | 'paid_back_on' | 'voided'>, day: (d: string) => string): string =>
  e.voided ? 'Taken off' : !e.by_staff ? 'Ajar' : `${e.staff ?? 'A former team member'}, ${e.paid_back_on ? `paid back ${day(e.paid_back_on)}` : 'to pay back'}`;
