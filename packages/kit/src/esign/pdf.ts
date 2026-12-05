import { RENDERER, type Block } from './content.ts';

// The PDFs: an agreement from its blocks, and the certificate of completion added after the last page of the signed
// copy (who signed, when, how, from where, the consent words, the SHA-256 of the text signed, the evidence hash).
// pdf-lib is loaded by dynamic import (an optional peer dependency), so apps that do not sign pay nothing for it.
// Deterministic: fixed dates and metadata, no object streams, standard fonts. The same input gives the same bytes.
interface PdfLib {
  PDFDocument: { create(): Promise<PdfDoc>; load(b: Uint8Array, o?: Record<string, unknown>): Promise<PdfDoc> };
  StandardFonts: { Helvetica: string; HelveticaBold: string };
  rgb(r: number, g: number, b: number): unknown;
}
interface PdfFont { widthOfTextAtSize(t: string, s: number): number; getCharacterSet(): number[] }
interface PdfPage { getSize(): { width: number; height: number }; drawText(t: string, o: Record<string, unknown>): void; drawLine(o: Record<string, unknown>): void }
interface PdfDoc {
  embedFont(n: string): Promise<PdfFont>; addPage(size?: [number, number]): PdfPage; getPageCount(): number;
  setTitle(t: string): void; setProducer(t: string): void; setCreator(t: string): void; setCreationDate(d: Date): void; setModificationDate(d: Date): void;
  save(o?: Record<string, unknown>): Promise<Uint8Array>;
}
async function lib(): Promise<PdfLib> {
  try { return (await import('pdf-lib')) as unknown as PdfLib; }
  catch { throw new Error('The pdf-lib package is not installed: add it to the app to make signed copies.'); }
}
const A4: [number, number] = [595.28, 841.89];
const MARGIN = 56, BOTTOM = 64;

export interface PdfOptions { title: string; createdAt: Date; footer?: string }
export interface SignatureLine { party: string; name: string; signature: string; when: string }

/** A writer that wraps text to the page width and starts a new page when the current one is full. */
async function writer(L: PdfLib, doc: PdfDoc, o: { footer?: string }) {
  const regular = await doc.embedFont(L.StandardFonts.Helvetica), bold = await doc.embedFont(L.StandardFonts.HelveticaBold);
  const known = new Set(regular.getCharacterSet());
  // the standard fonts cover Latin-1 and a little more: anything else would stop the render, so it becomes "?"
  const clean = (t: string) => Array.from(t.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\s+/g, ' '), (ch) => (known.has(ch.codePointAt(0)!) ? ch : '?')).join('');
  const ink = L.rgb(0.1, 0.1, 0.12), soft = L.rgb(0.4, 0.4, 0.45);
  let page!: PdfPage, y = 0;
  const width = A4[0] - 2 * MARGIN;
  const newPage = () => {
    page = doc.addPage(A4); y = A4[1] - MARGIN;
    if (o.footer) page.drawText(clean(o.footer).slice(0, 110), { x: MARGIN, y: 36, size: 8, font: regular, color: soft });
    page.drawText(`Page ${doc.getPageCount()}`, { x: A4[0] - MARGIN - 40, y: 36, size: 8, font: regular, color: soft });
  };
  const wrap = (t: string, font: PdfFont, size: number, w: number): string[] => {
    const lines: string[] = []; let cur = '';
    for (let word of clean(t).split(' ')) {
      while (font.widthOfTextAtSize(word, size) > w) {   // one word longer than the line (a hash, a URL): break it
        let n = word.length; while (n > 1 && font.widthOfTextAtSize(word.slice(0, n), size) > w - (cur ? font.widthOfTextAtSize(cur + ' ', size) : 0)) n--;
        if (cur && n <= 1) { lines.push(cur); cur = ''; continue; }
        lines.push((cur ? cur + ' ' : '') + word.slice(0, n)); cur = ''; word = word.slice(n);
      }
      const next = cur ? `${cur} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) > w) { lines.push(cur); cur = word; } else cur = next;
    }
    if (cur) lines.push(cur);
    return lines.length ? lines : [''];
  };
  const text = (t: string, s: { size?: number; bold?: boolean; indent?: number; gap?: number; color?: unknown } = {}) => {
    const size = s.size ?? 10.5, font = s.bold ? bold : regular, indent = s.indent ?? 0, lead = size * 1.4;
    for (const line of wrap(t, font, size, width - indent)) {
      if (y - lead < BOTTOM) newPage();
      y -= lead;
      page.drawText(line, { x: MARGIN + indent, y, size, font, color: s.color ?? ink });
    }
    y -= s.gap ?? 6;
  };
  const rule = () => { if (y - 12 < BOTTOM) newPage(); y -= 6; page.drawLine({ start: { x: MARGIN, y }, end: { x: A4[0] - MARGIN, y }, thickness: 0.5, color: soft }); y -= 6; };
  newPage();
  return { text, rule, newPage, soft };
}
function stamp(doc: PdfDoc, title: string, at: Date) {
  doc.setTitle(title); doc.setProducer(RENDERER); doc.setCreator('Almash kit'); doc.setCreationDate(at); doc.setModificationDate(at);
}

/** The agreement as a PDF: its blocks, then the signature lines when it is the signed copy. */
export async function agreementPdf(blocks: readonly Block[], o: PdfOptions, signatures: readonly SignatureLine[] = []): Promise<Uint8Array> {
  const L = await lib();
  const doc = await L.PDFDocument.create();
  stamp(doc, o.title, o.createdAt);
  const w = await writer(L, doc, { footer: o.footer });
  for (const b of blocks) {
    if (b.t === 'title') w.text(b.text, { size: 16, bold: true, gap: 10 });
    else if (b.t === 'h') w.text(b.text, { size: 12, bold: true, gap: 4 });
    else if (b.t === 'li') w.text(`-  ${b.text}`, { indent: 12, gap: 3 });
    else w.text(b.text);
  }
  if (signatures.length) {
    w.rule(); w.text('Signatures', { size: 12, bold: true, gap: 4 });
    for (const s of signatures) { w.text(`${s.party}: ${s.name}`, { bold: true, gap: 1 }); w.text(`${s.signature}. ${s.when}`, { gap: 8 }); }
  }
  return doc.save({ useObjectStreams: false });
}

export interface Certificate {
  document: string; contentSha256: string; verifyUrl?: string; at: Date;
  signers: Array<{ name: string; email?: string | null; method: string; signedAt: string; ip?: string | null; userAgent?: string | null; consentText: string; openedAt?: string | null; evidenceSha256: string }>;
}
/** The certificate of completion, added after the document's last page. */
export async function appendCertificate(pdf: Uint8Array, c: Certificate): Promise<Uint8Array> {
  const L = await lib();
  const doc = await L.PDFDocument.load(pdf, { updateMetadata: false });
  doc.setProducer(RENDERER); doc.setModificationDate(c.at);
  const w = await writer(L, doc, { footer: `Certificate of completion: ${c.document}` });
  w.text('Certificate of completion', { size: 16, bold: true, gap: 10 });
  w.text(`Document: ${c.document}`, { gap: 2 });
  w.text(`SHA-256 of the text signed: ${c.contentSha256}`, { gap: 2 });
  if (c.verifyUrl) w.text(`Check a copy of this file at ${c.verifyUrl}`, { gap: 2 });
  for (const s of c.signers) {
    w.rule();
    w.text(s.name, { size: 12, bold: true, gap: 3 });
    const rows: Array<[string, string | null | undefined]> = [['Email', s.email], ['Signed', s.signedAt], ['How', s.method === 'drawn' ? 'Drawn signature' : `Typed name: ${s.name}`], ['Opened', s.openedAt], ['IP address', s.ip],
      ['Device', s.userAgent], ['Consent', s.consentText], ['Evidence SHA-256', s.evidenceSha256]];
    for (const [k, v] of rows) if (v) w.text(`${k}: ${v}`, { gap: 2 });
  }
  return doc.save({ useObjectStreams: false });
}
