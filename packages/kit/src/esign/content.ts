// What a person signs, as data. An agreement's text (a published version, sql/esign.sql.tmpl) has {{fields}} filled
// for one person and becomes a list of blocks; the CONTENT KEY is the SHA-256 of everything the page and the PDF are
// made from. The sign page shows the blocks and sends the key back with the signature; the database accepts the
// signature only for the key the request was created with, so nobody signs a text other than the one on their screen.
// The PDF renderer is deterministic (the same blocks, title, footer and date give the same bytes); RENDERER changes
// whenever esign/pdf.ts would make different bytes, so a new renderer never passes for an older file.
export const RENDERER = 'kit-agreement-pdf-1';
export type Block = { t: 'title' | 'h' | 'p' | 'li'; text: string };
export interface ContentMeta { title: string; version: number; footer?: string }

/** Fill {{name}} fields. A field the text names and the values lack is an error: a contract never goes out with a hole. */
export function mergeFields(body: string, fields: Record<string, string | number>): string {
  const missing = new Set<string>();
  const out = body.replace(/\{\{\s*([a-z][a-z0-9_]*)\s*\}\}/gi, (_m, k: string) => {
    const v = fields[k];
    if (v === undefined || v === null || String(v).trim() === '') { missing.add(k); return ''; }
    return String(v);
  });
  if (missing.size) throw new Error(`The agreement needs a value for: ${[...missing].sort().join(', ')}.`);
  return out;
}
/** Plain text to blocks: `# ` a title, `## ` a heading, `- ` a list item, a blank line between paragraphs. */
export function toBlocks(text: string): Block[] {
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => { if (para.length) { out.push({ t: 'p', text: para.join(' ') }); para = []; } };
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) { flush(); continue; }
    const m = /^(#{1,2}|-|\*)\s+(.*)$/.exec(line);
    if (!m) { para.push(line); continue; }
    flush();
    out.push({ t: m[1] === '#' ? 'title' : m[1] === '##' ? 'h' : 'li', text: m[2]!.trim() });
  }
  flush();
  return out;
}
export const contentText = (blocks: readonly Block[], x: ContentMeta): string => JSON.stringify({ r: RENDERER, title: x.title, version: x.version, footer: x.footer ?? '', blocks });
export async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>)), (b) => b.toString(16).padStart(2, '0')).join('');
}
export const contentKey = (blocks: readonly Block[], x: ContentMeta): Promise<string> => sha256Hex(contentText(blocks, x));

/** One call for both sides: the blocks to show and the key to store, from a version's text and this person's values. */
export async function prepareContent(a: { title: string; version: number; body: string }, fields: Record<string, string | number> = {}, footer?: string): Promise<{ blocks: Block[]; contentSha256: string }> {
  const blocks = toBlocks(mergeFields(a.body, fields));
  if (!blocks.length) throw new Error('The agreement has no text.');
  return { blocks, contentSha256: await contentKey(blocks, { title: a.title, version: a.version, footer }) };
}

/** The same check the database makes, for the form: typed or drawn only (no paper), consent given, the signer's own name. */
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
export function signatureCheck(i: { method: string; signedName: string; signerName: string; consent: boolean; drawnKey?: string | null }): { ok: true } | { ok: false; message: string } {
  if (i.method !== 'typed' && i.method !== 'drawn') return { ok: false, message: 'Sign by typing your name or drawing your signature.' };
  if (i.method === 'drawn' && !i.drawnKey) return { ok: false, message: 'Draw your signature to continue.' };
  if (!i.consent) return { ok: false, message: 'Tick the box to agree to sign electronically.' };
  if (!norm(i.signedName) || norm(i.signedName) !== norm(i.signerName)) return { ok: false, message: `Type your full name as it appears on the document: ${i.signerName}.` };
  return { ok: true };
}
export const CONSENT_TEXT = 'I agree to sign this document electronically, and that my electronic signature has the same effect as a signature on paper.';
