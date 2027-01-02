import 'server-only';
import { stop } from '@almash/kit/time';
import { bestText, gapText, priceText } from '@almash/kit/supplier-quotes';
import { DOC_STAFF, DOC_STATE, DOC_TONE, type StaffDoc } from '@/features/people/words';
import type { Board } from '@/features/people/quote-words';
import { day, when } from '@/lib/format';
import { asStaff } from '@/server/staff';
import { card, date, dos, download, form, h2, link, list, note, p, page, q, quiet, req, text, UUID } from './kit';

// Lister documents and supplier quotes for the app (0291).
const ext = (type: string) => (type === 'application/pdf' ? 'pdf' : type === 'image/png' ? 'png' : 'jpg');
page({
  route: '/staff/lister-documents',
  get: async (c) => {
    const on = q(c, 'on', 36), rows = await asStaff<StaffDoc[]>('staff_read', 'lister_documents');
    return { title: 'Lister documents', blocks: [quiet('Is it readable, in the name of the lister, and still good? Approve it, or send it back with what to change. Each opening of a file is in the log.'),
      ...(rows.length ? [...rows.filter((d) => d.id === on), ...rows.filter((d) => d.id !== on)].map((d) => card([{ t: 'h3', text: `${DOC_STAFF[d.kind]}: ${d.name}` }, { t: 'badges', items: [{ text: DOC_STATE[d.status]!, tone: DOC_TONE[d.status] as 'ok' | 'warn' | 'bad' }] },
        quiet(`Sent ${stop(when(d.sent_at))}${d.expires_on ? ` Good until ${day(d.expires_on)}.` : ''}${d.note ? ` ${d.note}` : ''}`), d.reviewed_at ? quiet(`${d.by ? `${d.by}, ` : ''}${when(d.reviewed_at)}${d.reason ? `: ${d.reason}` : ''}`) : null,
        d.file ? { t: 'button', label: 'Open the file', kind: 'quiet', act: { act: 'open', label: 'Open the file', params: { id: d.id, ext: ext(d.type) } } } : null, link('Account', `/staff/accounts/${d.account_id}`),
        ...(d.status === 'sent' ? [form(`ok-${d.id}`, 'lister_document_decide', 'Approve', [date('until', `Last day it is good for${d.kind === 'insurance' ? '' : ' (when it has one)'}`, d.expires_on, d.kind === 'insurance' ? req : {})], { id: d.id, action: 'approve' }),
          form(`back-${d.id}`, 'lister_document_decide', 'Send it back', [text('reason', 'What to change (the lister reads it)', '', req)], { id: d.id, action: 'return' })] : [])])) : [quiet('No lister has sent a document yet.')])] };
  },
  acts: { ...dos('lister_document_decide'), open: (c) => { const id = String(c.body.id ?? ''), e = ['pdf', 'png', 'jpg'].includes(String(c.body.ext)) ? String(c.body.ext) : 'pdf'; return download(c, `/staff/file?kind=listerdoc&id=${UUID.test(id) ? id : ''}`, `document.${e}`, e === 'pdf' ? 'application/pdf' : e === 'png' ? 'image/png' : 'image/jpeg'); } }
});
page({
  route: '/staff/supplier-quotes',
  get: async () => {
    const b = await asStaff<Board>('staff_read', 'quotes_board');
    return { title: 'Supplier quotes', blocks: [note('accent', 'Add an item, a supplier or an answer on the website. Here you compare and see what to do next.'),
      ...(b.due.length ? [h2('Do next'), ...b.due.map((d) => p(`${d.supplier}: ${d.words}, ${day(d.due)}`))] : []),
      ...b.items.filter((i) => !i.closed).map((i) => card([{ t: 'h3', text: `${i.title}${i.quantity ? ` (${i.quantity})` : ''}` }, i.about ? link(i.about.label, i.about.href) : null,
        ...(i.quotes.length ? i.quotes.flatMap((x) => [p(`${x.supplier}: ${priceText(x) ?? gapText(x, 'unit_price')}${x.best ? `. ${bestText(x, i)}` : ''}`), quiet([x.verified ? '' : 'Not checked yet', x.lead_time ?? '', x.valid_until ? `good until ${day(x.valid_until)}` : ''].filter(Boolean).join(', ') || 'Checked')]) : [quiet('No answer yet.')])])),
      ...(b.items.some((i) => !i.closed) ? [] : [quiet('Nothing to compare yet.')]),
      list(b.suppliers.map((s, n) => ({ id: s.id ?? String(n), title: s.name, detail: [s.contact_name, s.contact_email, s.contact_phone, s.next_action ? `Next: ${s.next_action}${s.next_action_on ? `, ${day(s.next_action_on)}` : ''}` : ''].filter(Boolean).join(' · ') })), 'No supplier yet.', 'Suppliers')] };
  }
});
