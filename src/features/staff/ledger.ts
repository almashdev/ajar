import { money } from '@/lib/format';

// The ledger's reports: one database read per view, turned into titled tables. The Accounting page, the CSV and the PDF
// export all use these same rows, so what the accountant gets is what Finance saw.
export const VIEWS = { tb: 'Trial balance', pl: 'Profit and loss', bs: 'Balance sheet', gl: 'General ledger', tax: 'GST/HST return', payouts: 'Payouts owed', journal: 'Manual entries' } as const;
export type LedgerView = keyof typeof VIEWS;
export const isView = (v: string): v is LedgerView => Object.hasOwn(VIEWS, v);
export const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
export interface LedgerTable { title: string; head: string[]; rows: string[][] }
type R = Record<string, unknown>;
const list = (v: unknown): R[] => (Array.isArray(v) ? (v as R[]) : []);
const n = (v: unknown) => Number(v ?? 0);
const t = (v: unknown) => (v === null || v === undefined ? '' : String(v));

/** The tables for one view. `plain` writes amounts as 1234.56 (for the CSV), else as money. */
export function ledgerTables(d: R, plain = false): LedgerTable[] {
  const cur = t(d.currency) || 'CAD';
  const $ = (v: unknown) => (plain ? (n(v) / 100).toFixed(2) : money(n(v), cur));
  const blank = (v: unknown) => (n(v) ? $(v) : '');
  const tb = (title: string, head: string[], rows: string[][]): LedgerTable => ({ title, head, rows });
  switch (d.view) {
    case 'tb': {
      const rows = list(d.rows);
      return [tb('Trial balance', ['Account', 'Name', 'Debit', 'Credit'], [...rows.map((r) => [t(r.code), t(r.name), blank(n(r.debit_cents) - n(r.credit_cents) > 0 ? n(r.debit_cents) - n(r.credit_cents) : 0),
        blank(n(r.credit_cents) - n(r.debit_cents) > 0 ? n(r.credit_cents) - n(r.debit_cents) : 0)]),
        ['', 'Total', $(rows.reduce((a, r) => a + Math.max(n(r.debit_cents) - n(r.credit_cents), 0), 0)), $(rows.reduce((a, r) => a + Math.max(n(r.credit_cents) - n(r.debit_cents), 0), 0))]])];
    }
    case 'pl': {
      const rows = list(d.rows);
      return [tb('Revenue', ['Account', 'Name', 'Amount'], [...rows.filter((r) => r.type === 'revenue').map((r) => [t(r.code), t(r.name), $(r.cents)]), ['', 'Total revenue', $(d.revenue_cents)]]),
        tb('Expenses', ['Account', 'Name', 'Amount'], [...rows.filter((r) => r.type === 'expense').map((r) => [t(r.code), t(r.name), $(r.cents)]), ['', 'Total expenses', $(d.expense_cents)]]),
        tb('Result', ['', 'Measure', 'Amount'], [['', 'Net income', $(d.net_cents)]])];
    }
    case 'bs': {
      const rows = list(d.rows);
      const part = (type: string) => rows.filter((r) => r.type === type && n(r.cents) !== 0).map((r) => [t(r.code), t(r.name), $(r.cents)]);
      return [tb('Assets', ['Account', 'Name', 'Amount'], [...part('asset'), ['', 'Total assets', $(d.assets_cents)]]),
        tb('Liabilities', ['Account', 'Name', 'Amount'], [...part('liability'), ['', 'Total liabilities', $(d.liabilities_cents)]]),
        tb('Equity', ['Account', 'Name', 'Amount'], [...part('equity'), ['', 'Earnings to date', $(d.earnings_cents)], ['', 'Total equity', $(d.equity_cents)]])];
    }
    case 'gl': return [tb('General ledger', ['Date', 'Entry', 'Reference', 'What', 'Account', 'Debit', 'Credit', 'Lister or renter'],
      list(d.rows).map((r) => [t(r.posted_on), t(r.id), t(r.ref), t(r.memo), `${t(r.code)} ${t(r.name)}`, blank(r.debit_cents), blank(r.credit_cents), t(r.party)]))];
    case 'tax': return [tb('GST/HST return (GST34)', ['Line', 'What', 'Amount'], list(d.lines).map((r) => [t(r.line), t(r.label), $(r.cents)]))];
    case 'payouts': return [tb('Payouts owed', ['Lister', 'Email', 'Owed'], [...list(d.rows).map((r) => [t(r.name), t(r.email), $(r.cents)]), ['Total', '', $(d.total_cents)]])];
    case 'journal': return [tb('Manual entries', ['Entry', 'Date', 'What', 'Lines', 'By', 'State'], list(d.rows).map((r) => [t(r.id), t(r.posted_on), `${t(r.memo)}${r.ref ? ` (${t(r.ref)})` : ''}`,
      list(r.lines).map((l) => `${t(l.code)} ${n(l.debit_cents) ? `Dr ${$(l.debit_cents)}` : `Cr ${$(l.credit_cents)}`}`).join('; '), t(r.by), r.kind === 'reversal' ? 'Reversal' : r.reversed ? 'Reversed' : 'Posted']))];
    default: return [];
  }
}

/** A CSV with every table, one after another (quoted, so commas in names are safe). */
export function ledgerCsv(tables: LedgerTable[]): string {
  const q = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return tables.map((x) => [x.title, x.head.map(q).join(','), ...x.rows.map((r) => r.map(q).join(','))].join('\n')).join('\n\n') + '\n';
}
