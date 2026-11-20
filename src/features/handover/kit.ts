import 'server-only';
import { createHash } from 'node:crypto';
import { money } from '@/lib/format';
import { storage } from '@/integrations/storage';

// The dispute kit: one PDF with everything about a charge, the same for the renter and the lister (contact details
// masked) and with the payment facts added for the team (what a card dispute asks for). Every file is listed with its
// SHA-256 so either side can show a copy is unchanged; photos are printed in the kit, PDFs are listed.
type J = Record<string, unknown>;
interface Ev { id: string; kind: string; source: string; label: string; detail: J; key: string | null; content_type: string | null; at: string }
export interface Kit { claim: J; rental: J; lister: string; renter: string; evidence: Ev[]; missing: string[]; made_at: string; role?: string; staff?: J & { payments?: J[] } }
const KIND: Record<string, string> = { timeline: 'Timeline', pickup_photo: 'Pickup check photo', return_photo: 'Return check photo', document: 'Document', upload: 'Upload', note: 'Note' };
const SOURCE: Record<string, string> = { auto: 'Ajar records', lister: 'The lister', renter: 'The renter', staff: 'Trust and Safety' };
const t = (v: unknown) => (v === null || v === undefined || v === '' ? 'none' : String(v));
const at = (v: unknown) => (v ? new Date(String(v)).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : 'none');

export async function kitPdf(k: Kit): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const doc = await PDFDocument.create(); const font = await doc.embedFont(StandardFonts.Helvetica); const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const cur = t(k.rental.currency); const $ = (v: unknown) => (v === null || v === undefined ? 'none' : money(Number(v), cur));
  doc.setTitle(`Dispute kit ${t(k.claim.number)}`); doc.setSubject(`Rental ${t(k.rental.number)}`); doc.setCreator('Ajar');
  const W = 612, H = 792, M = 48; let page = doc.addPage([W, H]); let y = H - M;
  const clean = (v: string) => v.replace(/[^\x20-\x7E\n]/g, '?');
  const room = (h: number) => { if (y - h < M) { page = doc.addPage([W, H]); y = H - M; } };
  const text = (v: string, o: { size?: number; b?: boolean; grey?: boolean; indent?: number } = {}) => {
    const size = o.size ?? 10; const f = o.b ? bold : font; const max = W - 2 * M - (o.indent ?? 0);
    for (const para of clean(v).split('\n')) {
      let line = '';
      for (const word of para.split(' ')) {
        // a word longer than the line (a long number, a file name) is cut so nothing runs past the edge
        let w = word; while (f.widthOfTextAtSize(w, size) > max) w = w.slice(0, -1);
        const next = line ? `${line} ${w}` : w;
        if (f.widthOfTextAtSize(next, size) > max) { room(size + 4); page.drawText(line, { x: M + (o.indent ?? 0), y, size, font: f, color: o.grey ? rgb(0.4, 0.4, 0.4) : rgb(0.1, 0.1, 0.1) }); y -= size + 4; line = w; } else line = next;
      }
      room(size + 4); page.drawText(line, { x: M + (o.indent ?? 0), y, size, font: f, color: o.grey ? rgb(0.4, 0.4, 0.4) : rgb(0.1, 0.1, 0.1) }); y -= size + 4;
    }
  };
  const h2 = (v: string) => { y -= 10; room(30); text(v, { size: 13, b: true }); y -= 2; };
  const fact = (a: string, b: string) => text(`${a}: ${b}`);

  text(`Dispute kit: charge ${t(k.claim.number)}`, { size: 18, b: true });
  text(`Rental ${t(k.rental.number)}, ${t(k.rental.title)}. Made ${at(k.made_at)}${k.staff ? ' for the Ajar team' : k.role ? ` for the ${k.role}` : ''}.`, { grey: true });
  h2('The charge');
  fact('Type', t(k.claim.kind_label)); fact('Asked', $(k.claim.amount_cents)); fact('Approved', $(k.claim.approved_cents)); fact('Collected', $(k.claim.collected_cents));
  fact('Status', t(k.claim.status)); fact('Opened', at(k.claim.opened_at)); fact('Renter may answer until', at(k.claim.answer_by)); fact('Decided', at(k.claim.decided_at));
  h2('The rental');
  fact('Item', `${t(k.rental.title)} (${t(k.rental.category)})`); fact('Days', `${t(k.rental.first_day)} to ${t(k.rental.last_day)}`); fact('Rental total', $(k.rental.total_cents)); fact('Deposit hold', $(k.rental.deposit_cents));
  fact('Rental terms signed', at(k.rental.terms_signed_at)); fact('Picked up', at(k.rental.picked_up_at)); fact('Returned', at(k.rental.returned_at)); fact('Lister', k.lister); fact('Renter', k.renter);
  h2('What the lister says'); text(t(k.claim.lister_statement));
  h2('What the renter says'); text(k.claim.renter_statement ? t(k.claim.renter_statement) : 'No answer was given.');
  h2('The decision'); text(k.claim.decision ? t(k.claim.decision) : 'Not decided yet.');
  if (k.missing.length) text(`Evidence still missing: ${k.missing.join(', ')}.`, { b: true });
  if (k.staff) {
    h2('Payment facts (team copy)');
    fact('Renter', `${t(k.staff.renter_name)}, ${t(k.staff.renter_email)}`); fact('Lister', `${t(k.staff.lister_name)}, ${t(k.staff.lister_email)}`); fact('Decided by', t(k.staff.decided_by));
    for (const p of k.staff.payments ?? []) text(`${t(p.kind)} ${t(p.status)}: ${$(p.amount_cents)} (captured ${$(p.captured_cents)}), ${t(p.card)} ${t(p.funding)}, ${t(p.charge_id)}, ${at(p.at)}`, { indent: 10 });
  }
  h2(`Evidence (${k.evidence.length})`);
  let i = 0;
  for (const e of k.evidence) {
    i += 1;
    const file = e.key ? await storage().get(e.key).catch(() => null) : null;
    text(`${i}. ${KIND[e.kind] ?? e.kind}: ${e.label}`, { b: true });
    text(`From ${SOURCE[e.source] ?? e.source}, recorded ${at(e.at)}${e.detail?.taken_at ? `, taken ${at(e.detail.taken_at)}` : ''}`, { grey: true, indent: 10 });
    if (e.kind === 'timeline') for (const [a, b] of Object.entries(e.detail)) if (typeof b !== 'object' || b === null) text(`${a.replace(/_/g, ' ')}: ${/_at$|due_back/.test(a) ? at(b) : /_cents$/.test(a) ? $(b) : t(b)}`, { indent: 10 });
    if (e.key) text(file ? `SHA-256 ${createHash('sha256').update(file.body).digest('hex')}` : 'The file could not be read when this kit was made.', { grey: true, size: 8, indent: 10 });
    if (file && (e.content_type === 'image/jpeg' || e.content_type === 'image/png')) {
      try {
        const img = e.content_type === 'image/png' ? await doc.embedPng(file.body) : await doc.embedJpg(file.body);
        const s = Math.min((W - 2 * M) / img.width, 300 / img.height, 1); const w = img.width * s; const h = img.height * s;
        room(h + 8); page.drawImage(img, { x: M, y: y - h, width: w, height: h }); y -= h + 8;
      } catch { text('This photo could not be printed here; open it on the charge page.', { grey: true, indent: 10 }); }
    } else if (e.key) text('A PDF: open it on the charge page.', { grey: true, indent: 10 });
    y -= 4;
  }
  y -= 8; text('This kit lists what Ajar holds about this charge at the time it was made. Evidence is added, never changed; each file keeps its fingerprint.', { grey: true, size: 8 });
  return doc.save();
}
export const kitHeaders = (number: string) => ({ 'content-type': 'application/pdf', 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex', 'content-disposition': `attachment; filename="ajar-dispute-kit-${number.replace(/[^A-Za-z0-9-]/g, '')}.pdf"` });
