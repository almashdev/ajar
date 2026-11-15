// Accounting sync (YP-39): what Ajar pushes to the books, mapped to Xero's shapes. Pure, so it is unit tested; the
// adapter in src/integrations/accounting sends it. Amounts stay in cents until the last step. Tax goes as its own line
// on a no-tax invoice, so the books match Ajar's receipts to the cent whatever tax setup the books have.
export interface AcctLine { text: string; cents: number }
export interface AcctPayload {
  kind: 'invoice' | 'sale' | 'refund' | 'payout'; ref: string; of?: string; date: string; currency: string;
  contact: { name: string | null; email: string | null }; lines: AcctLine[]; tax_cents: number; total_cents: number;
}
export interface AcctCodes { sales: string; fees: string; payouts: string; tax: string }
const amt = (c: number) => Math.round(c) / 100;
const contact = (p: AcctPayload) => ({ Name: (p.contact.name || p.contact.email || 'Ajar member').slice(0, 255), ...(p.contact.email ? { EmailAddress: p.contact.email } : {}) });

/** Lines with tax as its own line; refuses a payload whose lines do not add up to its total. */
export function linesOf(p: AcctPayload, codes: AcctCodes) {
  const lines = p.lines.filter((l) => l.cents !== 0).map((l) => ({ Description: l.text.slice(0, 4000), Quantity: 1, UnitAmount: amt(l.cents), AccountCode: p.kind === 'payout' ? codes.payouts : /fee/i.test(l.text) ? codes.fees : codes.sales }));
  if (p.tax_cents) lines.push({ Description: 'Sales tax', Quantity: 1, UnitAmount: amt(p.tax_cents), AccountCode: codes.tax });
  const sum = p.lines.reduce((s, l) => s + l.cents, 0) + p.tax_cents;
  if (sum !== p.total_cents) throw new Error(`${p.ref}: lines add up to ${sum}, total is ${p.total_cents}`);
  return lines;
}
/** The Xero endpoint and body for one push. */
export function xeroRequest(p: AcctPayload, codes: AcctCodes): { path: string; body: Record<string, unknown> } {
  const base = { Contact: contact(p), Date: p.date, CurrencyCode: p.currency, LineAmountTypes: 'NoTax', Status: 'AUTHORISED', LineItems: linesOf(p, codes) };
  if (p.kind === 'refund') return { path: 'CreditNotes', body: { CreditNotes: [{ ...base, Type: 'ACCRECCREDIT', CreditNoteNumber: p.ref, Reference: p.of ?? p.ref }] } };
  if (p.kind === 'payout') return { path: 'Invoices', body: { Invoices: [{ ...base, Type: 'ACCPAY', InvoiceNumber: p.ref, Reference: p.ref, DueDate: p.date }] } };
  return { path: 'Invoices', body: { Invoices: [{ ...base, Type: 'ACCREC', InvoiceNumber: p.ref, Reference: p.ref, DueDate: p.date }] } };
}
/** The id Xero gave the record, from its reply. */
export function xeroId(reply: unknown): string | null {
  const r = reply as { Invoices?: Array<{ InvoiceID?: string }>; CreditNotes?: Array<{ CreditNoteID?: string }> };
  return r?.Invoices?.[0]?.InvoiceID ?? r?.CreditNotes?.[0]?.CreditNoteID ?? null;
}
