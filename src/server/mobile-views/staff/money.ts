import 'server-only';
import { owedLine, PAY_STATE, payoutLine, sayState, type Balance } from '@/features/staff/words';
import type { Block } from '@almash/kit/native-app/view';
import type { BankReceiptData } from '@almash/kit/payments/BankReceipts';
import { asStaff } from '@/server/staff';
import { said } from '@/lib/db/repo';
import { inDays, todayIso } from '@/lib/dates';
import { day, money, when } from '@/lib/format';
import { FINDER_STATE } from '@/features/leads/names';
import type { Finders } from '@/app/staff/finders/page';
import { SALE_WORDS, type SaleStatus } from '@/lib/sale';
import { VIEWS, isDay, isView, ledgerTables } from '@/features/staff/ledger';
import { REPORTS, isReport, reportTables } from '@/features/staff/reports';
import { button, card, chips, date, dos, download, email, find, form, h2, kv, list, may, note, p, page, q, quiet, req, select, text, to, yesNo } from './kit';
import { fileName } from './rules';
import { statementBlocks } from '../statement';
import { depositLines, invoiceState, monthName, paidBy, type Expenses, type Invoice, type Statement } from '@/features/money/words';

// Money pages: the app shows the facts. Refunds, payouts, payments, credit and the books are done on the website
// (rules.ts MONEY_ACTIONS); only terms, holds on a company account and rates are changed here.
const website = (what: string): Block => note('accent', `${what} on the website.`);
const stats = (items: Array<[string, string]>): Block => ({ t: 'stats', items: items.map(([label, value]) => ({ label, value })) });

page({
  route: '/staff/money',
  get: async (c) => {
    const et = may(c, 'admin', 'finance') ? await asStaff<{ rows: Array<{ reference: string; what: string | null; payer: string | null; amount_cents: number; sent_at: string | null }>; back: Array<{ id: string; reference: string; amount_cents: number; currency: string; owed_cents: number | null; reason: string; settled_at: string | null; share: string | null; share_cents: number | null; request_id: string | null }> }>('staff_read', 'etransfers') : null;
    const bank = et ? (await asStaff<BankReceiptData>('staff_read', 'bank_receipts')).waiting : [];
    const waiting = et?.rows ?? [];
    const back = (et?.back ?? []).filter((b) => !b.settled_at || b.share === 'ask');
    const owed = may(c, 'admin', 'finance') ? await asStaff<Balance[]>('staff_read', 'balances_owed') : [];
    const m = await asStaff<{ payments: Array<{ id: string; reference: string; kind: string; method: string; status: string; amount_cents: number; refunded_cents: number; card: string | null; created_at: string; disputed: boolean; request_id: string | null }>;
      payouts: Array<{ id: string; reference: string; lister: string; amount_cents: number; status: string; eligible_at: string; sent_at: string | null; error: string | null; hold_reason: string | null; account_ready: boolean }>;
      disputes: Array<{ id: string; reference: string | null; request_id: string | null; amount_cents: number; reason: string | null; due_at: string | null }>;
      totals: { charged_cents: number; holds_cents: number; paid_out_cents: number; owed_cents: number } }>('staff_read', 'money');
    const KIND: Record<string, string> = { charge: 'Charge', hold: 'Deposit hold', refund: 'Refund', manual: 'By hand', setup: 'Card saved' };
    return { title: 'Money', blocks: [stats([['Charged, less refunds', money(m.totals.charged_cents)], ['In deposit holds', money(m.totals.holds_cents)], ['Paid to listers', money(m.totals.paid_out_cents)], ['Owed to listers', money(m.totals.owed_cents)]]),
      website('Refunds, payout holds and payments by hand are recorded'),
      ...(bank.length ? [list(bank.map((b) => ({ id: b.id, title: `${money(b.amount_cents)}${b.sender ? ` from ${b.sender}` : ''}`, detail: [b.number ? `Likely ${b.number}` : '', b.why, when(b.at)].filter(Boolean).join(' · '), badge: { text: b.verified ? 'Waits' : 'Not proven', tone: 'warn' as const } })), '', 'e-Transfers from the bank')] : []),
      ...(back.length ? [list(back.map((b) => ({ id: b.id, title: b.share === 'ask' ? `${b.reference}: does the lister still get ${money(b.share_cents ?? 0, b.currency)}?` : `${b.reference}: ${money(b.owed_cents ?? 0, b.currency)} open`, detail: b.reason, to: b.request_id ? `/staff/requests/${b.request_id}` : undefined, badge: { text: 'Taken back', tone: 'warn' as const } })), '', 'Payments taken back')] : []),
      ...(owed.length ? [list(owed.map((b) => ({ id: b.id, title: `${b.number}: ${money(b.cents, b.currency)}`, detail: owedLine(b), to: `/staff/requests/${b.id}`, badge: b.sent ? { text: 'Says sent', tone: 'accent' as const } : { text: 'Owed', tone: 'warn' as const } })), '', 'Money owed to us')] : []),
      ...(m.disputes.length ? [list(m.disputes.map((d) => ({ id: d.id, title: `${d.reference ?? 'No rental found'}: ${money(d.amount_cents)}`, detail: `${d.reason ?? 'No reason given'}${d.due_at ? ` · answer before ${day(d.due_at)}` : ''}`, to: d.request_id ? `/staff/requests/${d.request_id}` : undefined, badge: { text: 'Dispute', tone: 'bad' as const } })), '', 'Card disputes to answer')] : []),
      ...(waiting.length ? [list(waiting.map((w) => ({ id: w.reference, title: `${w.reference}: ${money(w.amount_cents)}`, detail: [w.what, w.payer, w.sent_at ? `said sent ${when(w.sent_at)}` : 'not sent yet'].filter(Boolean).join(' · ') })), 'Nothing is waiting.', 'Waiting for an e-Transfer')] : []),
      list(m.payments.map((y) => ({ id: y.id, title: `${y.reference}: ${KIND[y.kind] ?? y.kind} ${money(y.amount_cents)}`, detail: `${sayState(PAY_STATE, y.status)}${y.disputed ? ', disputed' : ''}${y.refunded_cents ? ` · ${money(y.refunded_cents)} refunded` : ''} · ${y.card ?? y.method} · ${when(y.created_at)}`, to: y.request_id ? `/staff/requests/${y.request_id}` : undefined })), 'No payments yet.', 'Payments'),
      list(m.payouts.map((o) => ({ id: o.id, title: `${o.lister}: ${money(o.amount_cents)}`, detail: `${o.reference} · ${payoutLine(o)} · ${when(o.sent_at ?? o.eligible_at)}` })), 'No payouts yet.', 'Payouts to listers')] };
  }
});

page({
  route: '/staff/approvals',
  get: async () => {
    const a = await asStaff<{ refunds: Array<{ id: string; number: string; request_id: string; amount_cents: number; reason: string; asked_by: string | null; created_at: string }>; recent: Array<{ id: string; number: string; amount_cents: number; status: string; asked_by: string; decided_by: string | null; decided_at: string | null }>; limit_cents: number }>('staff_read', 'approvals');
    const STATE: Record<string, string> = { approved: 'Approved, sending', sending: 'Sending', done: 'Refunded', declined: 'Declined', failed: 'Failed at the provider' };
    return { title: 'Refund approvals', blocks: [quiet(`Finance refunds up to ${money(a.limit_cents)} at once. Above that, another Admin approves it.`), website('A refund is approved or declined'),
      list(a.refunds.map((r) => ({ id: r.id, title: `${r.number}: ${money(r.amount_cents)}`, detail: `${r.reason} · asked by ${r.asked_by ?? ''} · ${when(r.created_at)}`, to: `/staff/requests/${r.request_id}` })), 'Nothing waits for approval.', 'Waiting'),
      list(a.recent.map((r) => ({ id: r.id, title: `${r.number}: ${money(r.amount_cents)}`, detail: `${STATE[r.status] ?? r.status} · asked by ${r.asked_by} · decided by ${r.decided_by ?? 'the rules'}${r.decided_at ? ` · ${when(r.decided_at)}` : ''}` })), 'No refunds yet.', 'Recent')] };
  }
});

page({
  route: '/staff/wallet',
  get: async () => {
    const [d, g] = await Promise.all([asStaff<{ total_cents: number; accounts: Array<{ id: string; name: string; email: string; balance_cents: number }>; entries: Array<{ id: string; amount_cents: number; kind: string; note: string; at: string; number: string | null; name: string; by: string | null }> }>('staff_read', 'wallet'),
      asStaff<{ outstanding_cents: number; rows: Array<{ id: string; last4: string; number: string; buyer: string; for: string; amount_cents: number; status: string }> }>('staff_read', 'gift_cards')]);
    const KIND: Record<string, string> = { refund: 'Refund', gift: 'Gift', reimbursement: 'Paid back', spent: 'Spent', returned: 'Back from a cancellation', adjust: 'Correction', gift_card: 'Gift card' };
    const GIFT: Record<string, string> = { active: 'not used yet', used: 'used', voided: 'cancelled' };
    return { title: 'Wallets', blocks: [p(`Credit members hold on Ajar: ${money(d.total_cents)} in all.`), website('Credit is given'),
      list(d.accounts.map((a) => ({ id: a.id, title: a.name, detail: a.email, trailing: money(a.balance_cents), to: `/staff/accounts/${a.id}` })), 'No member holds credit.', 'Balances'),
      list(g.rows.map((x) => ({ id: x.id, title: `${x.number}: ${money(x.amount_cents)}`, detail: `${x.buyer} for ${x.for}, ending ${x.last4}, ${GIFT[x.status] ?? x.status}` })), 'No gift card sold yet.', `Gift cards (${money(g.outstanding_cents)} not used)`),
      list(d.entries.map((e) => ({ id: e.id, title: `${e.name}: ${money(e.amount_cents)}`, detail: `${KIND[e.kind] ?? e.kind}${e.number ? ` (${e.number})` : ''}: ${e.note} · ${day(e.at)}${e.by ? ` · ${e.by}` : ''}` })), 'No movements yet.', 'Newest movements')] };
  }
});

page({
  route: '/staff/sales',
  get: async (c) => {
    const FILTERS: Array<[string, string]> = [['', 'All'], ['paid', 'Waiting for handover'], ['return_asked', 'Returns'], ['handed_over', 'Handed over'], ['closed', 'Complete']];
    const status = FILTERS.some(([k]) => k === q(c, 'status')) ? q(c, 'status') : '';
    const d = await asStaff<{ on: boolean; return_days: number; rows: Array<{ id: string; number: string; title: string; qty: number; total_cents: number; lister_earnings_cents: number; currency: string; status: SaleStatus; paid_at: string | null; return_until: string | null; final_sale: boolean; buyer_email: string; seller_email: string; refunds: Array<{ amount_cents: number; status: string }> }>; totals: { paid_30: number; open_returns: number; waiting_handover: number } }>('staff_read', 'sales', { status });
    return { title: 'Sales', blocks: [quiet(`Items members bought from listers. ${d.on ? `Regular sales can come back within ${d.return_days} days.` : 'Selling is switched off in Settings.'} Paid in 30 days: ${d.totals.paid_30}. Waiting for handover: ${d.totals.waiting_handover}. Returns open: ${d.totals.open_returns}.`),
      chips(FILTERS.map(([k, l]) => [l, to('/staff/sales', { status: k }), k === status])), website('A stuck order is settled'),
      ...(d.rows.length ? d.rows.map((r) => card([{ t: 'h3', text: `${r.number}: ${r.qty > 1 ? `${r.qty} × ` : ''}${r.title}` }, kv([['Status', SALE_WORDS[r.status] ?? r.status], ['Paid', r.paid_at ? day(r.paid_at) : ''], ['Total', money(r.total_cents, r.currency)], ['Seller keeps', money(r.lister_earnings_cents, r.currency)], ['Buyer', r.buyer_email], ['Seller', r.seller_email],
        ['Returns', r.final_sale ? 'Final sale' : r.return_until ? `Until ${day(r.return_until)}` : ''], ['Refunds', r.refunds.map((f) => `${money(f.amount_cents, r.currency)} ${f.status}`).join(', ')]])])) : [quiet('No orders yet.')])] };
  }
});

page({
  route: '/staff/currencies',
  get: async () => {
    const d = await asStaff<{ base: string; auto: boolean; rows: Array<{ currency: string; per_base: number | null; day: string | null; source: string | null; by: string | null; listers: number }>; history: Array<{ currency: string; day: string; per_base: number; source: string }> }>('staff_read', 'currencies');
    const SRC: Record<string, string> = { bank: 'Bank of Canada', manual: 'Typed by our team' };
    return { title: 'Currencies', blocks: [quiet(`Ajar's base currency is ${d.base}. ${d.auto ? 'Rates are fetched once a day.' : 'Daily fetching is off in Settings.'}`),
      list(d.rows.map((r) => ({ id: r.currency, title: r.currency, detail: [r.day ? day(r.day) : '', r.source ? `${SRC[r.source] ?? r.source}${r.by ? ` (${r.by})` : ''}` : '', `${r.listers} ${r.listers === 1 ? 'lister' : 'listers'}`].filter(Boolean).join(' · '), trailing: r.per_base === null ? 'No rate' : String(Number(r.per_base)) })), 'Only the base currency is on the list.'),
      ...(d.rows.length ? [h2('Type today\'s rate'), form('rate', 'fx_set', 'Save the rate', [select('currency', 'Currency', d.rows.map((r): [string, string] => [r.currency, r.currency])), text('per_base', `How many for 1 ${d.base}`, '', req)])] : []),
      h2('Recent rates'), { t: 'table', head: ['Date', 'Currency', `For 1 ${d.base}`, 'Source'], rows: d.history.map((h) => [day(h.day), h.currency, String(Number(h.per_base)), SRC[h.source] ?? h.source]) }] };
  },
  acts: dos('fx_set')
});

type R = Record<string, unknown>;
const range = (d: R | null, from: string, till: string): Block[] => [form('range', 'find', 'Show', [date('from', 'From', d?.from ?? from), date('to', 'To', d?.to ?? till), { id: 'account', kind: 'text', label: 'Account for the general ledger (blank: all)' }])];

page({
  route: '/staff/accounting',
  get: async (c) => {
    const view = isView(q(c, 'view')) ? q(c, 'view') : 'tb';
    const p_ = { view, ...(isDay(q(c, 'from')) ? { from: q(c, 'from') } : {}), ...(isDay(q(c, 'to')) ? { to: q(c, 'to') } : {}), ...(/^\d{4}$/.test(q(c, 'account')) ? { account: q(c, 'account') } : {}) };
    let d: R | null = null, error = '';
    try { d = await asStaff<R>('staff_read', 'accounting', p_); } catch (e) { error = said(e); }
    const periods = Array.isArray(d?.periods) ? (d.periods as Array<{ month: string; closed_at: string; by: string | null }>) : [];
    const keep = { from: String(d?.from ?? ''), to: String(d?.to ?? ''), account: q(c, 'account') };
    return { title: 'Accounting', blocks: [quiet(`Ajar keeps its own books. Amounts are in ${String(d?.currency ?? 'CAD')}.`),
      chips(Object.entries(VIEWS).map(([k, label]) => [label, to('/staff/accounting', { view: k, from: keep.from, to: keep.to }), k === view])), ...range(d, q(c, 'from'), q(c, 'to')),
      ...(error ? [note('bad', error)] : []), ...(d && view === 'journal' && Number(d.problems) > 0 ? [note('bad', `${Number(d.problems)} money events could not be posted. They are on the to do list for Finance.`)] : []),
      ...(d ? ledgerTables(d).flatMap((t): Block[] => [h2(t.title), t.rows.length ? { t: 'table', head: t.head, rows: t.rows.map((r) => r.map(String)) } : quiet('Nothing in this period.')]) : []),
      ...(d ? [button('Download CSV', 'file', { view, format: 'csv', ...keep }, { quiet: true }), button('Download PDF', 'file', { view, format: 'pdf', ...keep }, { quiet: true })] : []),
      ...(view === 'journal' ? [website('Manual entries, reversals and closing a month are done'), list(periods.map((x) => ({ id: x.month, title: String(x.month).slice(0, 7), detail: `${day(x.closed_at)} · ${x.by ?? ''}` })), 'No month is closed yet.', 'Closed months')] : [])] };
  },
  acts: {
    find: async (c) => ({ to: to('/staff/accounting', Object.fromEntries(['view', 'from', 'to', 'account'].map((k) => [k, String(c.body[k] ?? c.query.get(k) ?? '')]))) }),
    file: (c) => {
      const b = c.body, view = String(b.view ?? ''), format = b.format === 'pdf' ? 'pdf' : 'csv';
      const u = new URLSearchParams({ view, format });
      for (const k of ['from', 'to', 'account']) if (b[k]) u.set(k, String(b[k]).slice(0, 10));
      return download(c, `/staff/accounting/export?${u}`, fileName(`ajar-${isView(view) ? VIEWS[view] : 'ledger'}`, format), format === 'pdf' ? 'application/pdf' : 'text/csv');
    }
  }
});

page({
  route: '/staff/reports',
  get: async (c) => {
    const report = isReport(q(c, 'report')) ? q(c, 'report') : 'sales';
    const p_ = { report, ...(isDay(q(c, 'from')) ? { from: q(c, 'from') } : {}), ...(isDay(q(c, 'to')) ? { to: q(c, 'to') } : {}) };
    let d: R | null = null, error = '';
    try { d = await asStaff<R>('staff_read', 'reports', p_); } catch (e) { error = said(e); }
    const keep = { from: String(d?.from ?? ''), to: String(d?.to ?? '') };
    return { title: 'Reports', blocks: [quiet('Paid rentals in the period you choose (the last 30 days unless you change it).'),
      chips(Object.entries(REPORTS).map(([k, label]) => [label, to('/staff/reports', { report: k, ...keep }), k === report])),
      form('range', 'find', 'Show', [date('from', 'From', keep.from), date('to', 'To', keep.to)], { report }),
      ...(error ? [note('bad', error)] : []),
      ...(d ? reportTables(d).flatMap((t): Block[] => [h2(t.title), t.rows.length ? { t: 'table', head: t.head, rows: t.rows.map((r) => r.map(String)) } : quiet('Nothing in this period.')]) : []),
      ...(d ? [button('Download the spreadsheet', 'file', { report, ...keep }, { quiet: true })] : [])] };
  },
  acts: {
    find: find('/staff/reports', ['report', 'from', 'to']),
    file: (c) => {
      const b = c.body, report = String(b.report ?? '');
      const u = new URLSearchParams({ report });
      for (const k of ['from', 'to']) if (b[k]) u.set(k, String(b[k]).slice(0, 10));
      return download(c, `/staff/reports/export?${u}`, fileName(`ajar-${isReport(report) ? REPORTS[report] : 'report'}`, 'xlsx'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    }
  }
});

interface Co { id: string; name: string; legal_name: string | null; tax_number: string | null; net_days: number; credit_limit_cents: number; open_cents: number; status: string; created_at: string; members: number; owner: string | null; note: string | null; to_invoice: number }
// members who bring listers for a fixed fee (0292): read here, settled on the website
page({
  route: '/staff/finders',
  get: async () => {
    const d = await asStaff<Finders>('staff_read', 'lead_finders');
    return { title: 'Lead finders', blocks: [quiet('Members who bring us businesses that want to list. They get a fixed fee for each one that lists.'), website('Add a lead finder, and write down a fee that was paid,'),
      list(d.rows.map((r) => ({ id: r.id, title: r.business, detail: `${r.finder} · ${day(r.created_at)} · ${r.state === 'ready' ? 'the fee is to be paid' : FINDER_STATE[r.state]}${r.why ? `: ${r.why}` : ''}`, trailing: money(r.fee_cents) })), 'Nobody was brought yet.', 'Businesses they brought'),
      list(d.finders.map((f) => ({ id: f.id, title: f.active ? f.name : `${f.name} (stopped)`, detail: `${f.email} · ${f.brought} brought, ${f.won} listed`, trailing: money(f.fee_cents) })), 'No lead finder yet.', 'Lead finders')] };
  }
});

const CO: Record<string, string> = { pending: 'Waiting for approval', approved: 'Approved', on_hold: 'On hold', closed: 'Closed' };
page({
  route: '/staff/companies',
  get: async (c) => {
    const d = await asStaff<{ defaults: { net_days: number; credit_cents: number }; rows: Co[]; invoices: Array<{ id: string; number: string; company: string; issued_at: string; due_on: string; total_cents: number; currency: string; status: string; paid_at: string | null; overdue: boolean }> }>('staff_read', 'companies');
    const can = may(c, 'admin', 'finance'), one = d.rows.find((x) => x.id === q(c, 'id', 40));
    const line = (x: Co) => `${CO[x.status] ?? x.status}${x.note ? `: ${x.note}` : ''} · net ${x.net_days}, limit ${money(x.credit_limit_cents)} · ${money(x.open_cents)} unpaid${x.to_invoice ? `, ${x.to_invoice} to invoice` : ''}`;
    if (one) return { title: one.name, blocks: [kv([['Legal name', one.legal_name ?? ''], ['Owner', one.owner ?? ''], ['Tax number', one.tax_number ?? ''], ['Team', one.members], ['Since', day(one.created_at)]]), p(line(one)),
      ...(can ? [form('terms', 'company_decide', 'Save', [select('action', 'Do', [['approve', 'Approve with these terms'], ['terms', 'Change terms only']]), text('net_days', 'Net days', d.defaults.net_days), text('credit', 'Credit limit', d.defaults.credit_cents / 100)], { id: one.id }),
        form('state', 'company_decide', 'Do it', [select('action', 'Do', [['hold', 'Put on hold'], ['reopen', 'Reopen'], ['close', 'Close'], ['issue', 'Issue the invoice now']]), text('note', 'Note (shown to staff)')], { id: one.id }, 'Apply this to the company?')] : [])] };
    return { title: 'Business accounts', blocks: [quiet('Companies rent on one monthly invoice, inside a credit limit. A company 15 days overdue is put on hold until it pays.'),
      list(d.rows.map((x) => ({ id: x.id, title: x.name, detail: line(x), to: `/staff/companies?id=${x.id}` })), 'No business accounts yet.'),
      ...(can ? [website('A company payment is recorded')] : []),
      list(d.invoices.map((i) => ({ id: i.id, title: `${i.number}: ${i.company} ${money(i.total_cents, i.currency)}`, detail: `Issued ${day(i.issued_at)}, due ${day(i.due_on)} · ${i.status === 'paid' ? `Paid ${day(i.paid_at)}` : i.status === 'void' ? 'Cancelled' : i.overdue ? 'Overdue' : 'Open'}` })), 'No invoices yet.', 'Invoices')] };
  },
  acts: dos('company_decide')
});

// ---- invoices to anyone, lister statements, expenses (0290): read here, done on the website
type Inv = Invoice & { id: string; to_email: string; void_why: string | null };
const tone = (i: Pick<Invoice, 'status' | 'overdue'>) => (i.overdue ? 'bad' as const : i.status === 'paid' ? 'ok' as const : 'accent' as const);
page({
  route: '/staff/invoices',
  get: async () => {
    const d = await asStaff<{ open_cents: number; late_cents: number; rows: Inv[] }>('staff_read', 'invoices');
    return { title: 'Invoices', blocks: [stats([['Waiting for payment', money(d.open_cents)], ['Of it late', money(d.late_cents)]]), website('An invoice is written, sent and cancelled'),
      list(d.rows.map((i) => ({ id: i.id, title: `${i.number}: ${i.to_company ?? i.to_name}`, detail: `${money(i.total_cents)}, pay by ${day(i.due_on)}`, to: `/staff/invoices/${i.id}`, badge: { text: invoiceState(i), tone: tone(i) } })), 'No invoices yet.')] };
  }
});
page({
  route: '/staff/invoices/:id',
  get: async (c) => {
    const i = await asStaff<Inv | null>('staff_read', 'invoices', { id: c.params.id ?? '' });
    if (!i) return { title: 'Invoice', blocks: [note('bad', 'That invoice was not found.')] };
    return { title: `Invoice ${i.number}`, blocks: [kv([['For', [i.to_company, i.to_name].filter(Boolean).join(', ')], ['Email', i.to_email], ['State', i.paid_at ? `Paid ${day(i.paid_at)}` : invoiceState(i)], ['Pay by', day(i.due_on)], ['GST/HST', money(i.tax_cents)], ['Total', money(i.total_cents)], ...depositLines(i, money), ['Cancelled', i.void_why ?? '']]),
      ...(i.status === 'paid' || i.status === 'void' ? [] : [website('It is sent, reminded or cancelled')]), list(i.lines.map((l, n) => ({ id: String(n), title: l.text, detail: `${l.qty} at ${money(l.unit_cents)}`, trailing: money(l.cents) })), '', 'Lines'), ...(i.note ? [p(i.note)] : [])] };
  }
});
page({
  route: '/staff/statements',
  get: async () => {
    const d = await asStaff<{ by_hand: Array<{ id: string; item: string; rental: string; request_id: string; lister: string; cents: number; currency: string; since: string }>; rows: Array<{ id: string; month: string; lister: string; currency: string; net_cents: number; sent_at: string | null; waiting_cents: number }> }>('staff_read', 'statements');
    return { title: 'Lister statements', blocks: [website('Statements are drafted, approved and sent, and a payout by hand is recorded'),
      ...(d.by_hand.length ? [list(d.by_hand.map((h) => ({ id: h.id, title: `${h.lister}, ${money(h.cents, h.currency)}`, detail: `For ${h.item} on rental ${h.rental}, since ${day(h.since)}`, to: `/staff/requests/${h.request_id}`, badge: { text: 'Pay by hand', tone: 'accent' as const } })), 'Nothing to pay by hand.')] : []),
      list(d.rows.map((r) => ({ id: r.id, title: `${r.lister}, ${monthName(r.month)}`, detail: `${money(r.net_cents, r.currency)} open${r.waiting_cents ? `, ${money(r.waiting_cents, r.currency)} not collected` : ''}`, to: `/staff/statements/${r.id}`, badge: r.sent_at ? { text: 'Sent', tone: 'ok' as const } : { text: 'Draft', tone: 'accent' as const } })), 'No statements yet.')] };
  }
});
page({
  route: '/staff/statements/:id',
  get: async (c) => {
    const s = await asStaff<Statement | null>('staff_read', 'statements', { id: c.params.id ?? '' });
    if (!s) return { title: 'Statement', blocks: [note('bad', 'That statement was not found.')] };
    return { title: `${s.lister}, ${monthName(s.month)}`, blocks: [...(s.status === 'draft' ? [website('This draft is approved and sent')] : [quiet(`Sent ${when(s.sent_at)}`)]), ...statementBlocks(s)] };
  }
});
page({
  route: '/staff/expenses',
  get: async () => {
    const d = await asStaff<Expenses>('staff_read', 'expenses');
    return { title: 'Expenses', blocks: [stats([['Spent this month', money(d.month_cents)], ['To pay back to the team', money(d.owed.reduce((n, o) => n + o.cents, 0))], ['Without a receipt', String(d.no_receipt)]]), website('Expenses and receipts are added'),
      list(d.plans.map((x) => ({ id: x.id, title: x.vendor, detail: `${x.what}, next ${day(x.next_on)}`, trailing: `${money(x.amount_cents)} a ${x.every}`, ...(x.due ? { badge: { text: 'To record', tone: 'warn' as const } } : {}) })), 'No subscriptions yet.', 'Subscriptions'),
      list(d.rows.map((e) => ({ id: e.id, title: `${e.vendor}: ${money(e.amount_cents)}`, detail: `${e.what}, ${day(e.spent_on)}, ${paidBy(e, day)}`, to: `/staff/expenses/${e.id}`, ...(e.has_receipt || e.voided ? {} : { badge: { text: 'No receipt', tone: 'warn' as const } }) })), 'No expenses yet.', 'All expenses')] };
  }
});
page({
  route: '/staff/expenses/:id',
  get: async (c) => {
    const e = await asStaff<{ number: string; spent_on: string; vendor: string; what: string; account: string; amount_cents: number; tax_cents: number; by_staff: boolean; staff: string | null; paid_back_on: string | null; has_receipt: boolean; receipt_type: string | null; voided_at: string | null; void_why: string | null } | null>('staff_read', 'expenses', { id: c.params.id ?? '' });
    if (!e) return { title: 'Expense', blocks: [note('bad', 'That expense was not found.')] };
    return { title: `${e.number}: ${e.vendor}`, blocks: [kv([['What for', e.what], ['Kind of cost', e.account], ['Day', day(e.spent_on)], ['Amount', money(e.amount_cents)], ['GST/HST in it', money(e.tax_cents)], ['Who paid', paidBy({ ...e, voided: !!e.voided_at }, day)], ['Taken off', e.void_why ?? '']]),
      e.has_receipt ? button('Open the receipt', 'file', { type: e.receipt_type ?? '' }, { quiet: true }) : quiet('No receipt yet.'), website('A receipt is added and money is marked as paid back')] };
  },
  acts: { file: (c) => { const t = c.body.type === 'application/pdf' ? 'application/pdf' : c.body.type === 'image/png' ? 'image/png' : 'image/jpeg'; return download(c, `/staff/file?kind=receipt&id=${encodeURIComponent(c.params.id ?? '')}`, fileName('receipt', t.split('/')[1]!.replace('jpeg', 'jpg')), t); } }
});

// ---- fees, both ends of a rental
interface Pv { subtotal_cents: number; renter_fee_bps: number; renter_fee_cents: number; tax_cents: number; renter_pays_cents: number; commission_bps: number; commission_cents: number; lister_keeps_cents: number; ajar_earns_cents: number }
interface Fees { notice_days: number; planned: Array<{ id: string; what: string; bps: number | null; before_bps: number | null; starts_on: string }>; tax: Array<{ id: string; label: string; bps: number; applies_to: string; active: boolean }>; renter_fee_min_cents: number | null; history: Array<{ at: string; action: string; subject: string; detail: Record<string, unknown>; by: string }>; categories: Array<{ id: string; name: string; commission_bps: number | null; renter_fee_bps: number | null }>; default_percent: number; renter_default_percent: number; commission_min_cents: number | null; overrides: Array<{ id: string; name: string; email: string; commission_bps: number | null; renter_fee_bps: number | null }> }
page({
  route: '/staff/fees',
  get: async (c) => {
    const r = await asStaff<Fees>('staff_read', 'rental_rules');
    const from = inDays(todayIso(), r.notice_days);
    const edit = may(c, 'admin', 'finance'), pct = (bps: number | null) => (bps == null ? '' : String(bps / 100));
    const shown = (bps: number | null, d: number) => (bps == null ? `${d}% (default)` : `${bps / 100}%`);
    const amount = q(c, 'amount', 12);
    const pv = amount ? await asStaff<Pv>('staff_read', 'fee_preview', { amount, category: q(c, 'category', 40), email: q(c, 'email', 200) }).catch((e: unknown) => ({ error: said(e) })) : null;
    const tax = r.tax.find((t) => t.id === q(c, 'tax', 40));
    const cat = r.categories.find((x) => x.id === q(c, 'cat', 40)), lister = r.overrides.find((o) => o.id === q(c, 'account', 40));
    const rates = (values: Record<string, string>, x: { commission_bps: number | null; renter_fee_bps: number | null }): Block[] => (['renter', 'lister'] as const).map((side) => form(side, 'commission_set', 'Save', [text('percent', side === 'renter' ? 'Renter fee, percent (empty: default)' : 'Commission, percent (empty: default)', pct(side === 'renter' ? x.renter_fee_bps : x.commission_bps)), ...(side === 'lister' ? [date('from', 'Starts on', from)] : [])], { ...values, side }));
    if (edit && tax) return { title: tax.label, blocks: [form('tax', 'tax_rule_set', 'Save', [text('percent', 'Percent', tax.bps / 100), yesNo('active', 'Charged', tax.active)], { id: tax.id })] };
    if (edit && cat) return { title: cat.name, blocks: rates({ category: cat.id }, cat) };
    if (edit && lister) return { title: lister.name, blocks: [quiet(lister.email), ...rates({ account: lister.id }, lister)] };
    return { title: 'Fees', blocks: [quiet(`The renter pays a service fee on top; the lister pays a commission. A lister's own rate wins over the category's, and that over the default (${r.renter_default_percent}% renter fee, ${r.default_percent}% commission).`),
      h2('What a rental pays'), form('preview', 'find', 'Work it out', [text('amount', 'Rental price', amount || '100', req), select('category', 'Category', [['', 'Default'], ...r.categories.map((x): [string, string] => [x.id, x.name])], q(c, 'category', 40)), email('email', 'Lister email (optional)', q(c, 'email', 200))]),
      ...(pv && 'error' in pv ? [note('bad', pv.error)] : pv ? [kv([['Renter pays', `${money(pv.renter_pays_cents)} (rental ${money(pv.subtotal_cents)}, fee ${money(pv.renter_fee_cents)}, tax ${money(pv.tax_cents)})`], ['Lister keeps', `${money(pv.lister_keeps_cents)} (commission ${money(pv.commission_cents)})`], ['Ajar earns', `${money(pv.ajar_earns_cents)} before card costs`]])] : []),
      h2('Defaults and minimums'), kv([['Renter service fee', `${r.renter_default_percent}%, at least ${money(r.renter_fee_min_cents ?? 0)}`], ['Lister commission', `${r.default_percent}%, at least ${money(r.commission_min_cents ?? 0)}`]]),
      ...(edit ? [form('defaults', 'fees_default_set', 'Save the defaults', [text('renter_percent', 'Renter fee, percent', r.renter_default_percent), text('renter_min', 'Smallest renter fee', (r.renter_fee_min_cents ?? 0) / 100), text('lister_percent', 'Commission, percent', r.default_percent), text('lister_min', 'Smallest commission', (r.commission_min_cents ?? 0) / 100), date('from', 'A new commission percent starts on', from)], {}, 'New quotes use these fees, and listers get an email when their commission changes. Save?')] : []),
      ...(r.planned.length ? [h2('Planned changes'), ...r.planned.map((x) => card([{ t: 'h3', text: x.what }, quiet(`${x.before_bps == null ? 'Default' : `${x.before_bps / 100}%`} now, ${x.bps == null ? 'default' : `${x.bps / 100}%`} from ${day(x.starts_on)}`), edit ? button('Take it back', 'fee_change_cancel', { id: x.id }, { confirm: 'Take back this change? Listers who already read about it get an email that their rate stays.' }) : null]))] : []),
      list(r.tax.map((t) => ({ id: t.id, title: t.label, detail: `${t.bps / 100}%${t.active ? '' : ' (off)'} on ${t.applies_to === 'fee' ? 'the service fee' : t.applies_to === 'rental' ? 'the rental' : 'rental and fee'}`, to: edit ? `/staff/fees?tax=${t.id}` : undefined })), 'No tax rules.', 'Tax'),
      list(r.categories.map((x) => ({ id: x.id, title: x.name, detail: `Renter fee ${shown(x.renter_fee_bps, r.renter_default_percent)} · commission ${shown(x.commission_bps, r.default_percent)}`, to: edit ? `/staff/fees?cat=${x.id}` : undefined })), '', 'By category'),
      list(r.overrides.map((o) => ({ id: o.id, title: o.name, detail: `${o.email} · renter fee ${o.renter_fee_bps == null ? 'category rate' : `${o.renter_fee_bps / 100}%`} · commission ${o.commission_bps == null ? 'category rate' : `${o.commission_bps / 100}%`}`, to: edit ? `/staff/fees?account=${o.id}` : undefined })), 'No lister has a rate of their own.', 'Listers with their own rate'),
      ...(edit ? [h2('Give a lister their own rate'), form('own', 'commission_set', 'Save the rate', [email('email', 'Lister\'s email', '', req), select('side', 'Which fee', [['lister', 'Lister commission'], ['renter', 'Renter service fee on their items']]), text('percent', 'Percent', '', req), date('from', 'A commission starts on', from)])] : []),
      list(r.history.map((h, i) => ({ id: String(i), title: `${h.action.replace('fees.', '')} ${h.subject === 'settings' ? 'defaults' : h.subject}`, detail: `${Object.entries(h.detail ?? {}).map(([k, v]) => `${k.replace(/_/g, ' ')} ${v === null ? 'default' : String(v)}`).join(', ')} · ${h.by} · ${when(h.at)}` })), 'No fee changes yet.', 'Changes')] };
  },
  acts: { ...dos('commission_set', 'fee_change_cancel', 'fees_default_set', 'tax_rule_set'), find: find('/staff/fees', ['amount', 'category', 'email']) }
});
