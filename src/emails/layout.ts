import { CONTENT_END, CONTENT_START } from '@almash/kit/email';
import { BRAND, legalLine } from './brand.ts';

// The wordmark sits on its own cream plate: mail apps that force a dark page would hide its dark letters.
// The one layout (ported in shape from the source platform's emails/src/layout.mjs: header, card, button, footer with
// the legal line and unsubscribe; re-skinned for Ajar). Tables and inline styles only, so every mail client draws it.
export const esc = (s: unknown): string => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export interface Block { kind: 'p' | 'h' | 'button' | 'facts' | 'quote' | 'small'; text?: string; href?: string; rows?: Array<[string, string]> }
export interface EmailDoc { subject: string; preheader: string; heading: string; blocks: Block[]; category: 'transactional' | 'marketing' | 'staff'; unsubscribeUrl?: string; /** our mailing address, when it is written in Settings */ address?: string; /** more footer lines, above the unsubscribe link */ footer?: string[] }
export interface Rendered { subject: string; html: string; text: string; category: EmailDoc['category']; unsubscribe_url?: string }

const c = BRAND.colors;
function block(b: Block): string {
  switch (b.kind) {
    case 'h': return `<h2 style="margin:24px 0 8px;font:700 18px ${BRAND.font};color:${c.ink}">${esc(b.text)}</h2>`;
    case 'button': return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0"><tr><td style="background:${c.jade};border-radius:10px"><a href="${esc(b.href)}" style="display:inline-block;padding:13px 22px;font:600 16px ${BRAND.bodyFont};color:#FFFFFF;text-decoration:none">${esc(b.text)}</a></td></tr></table>`;
    case 'facts': return `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:16px 0;border-top:1px solid ${c.line}">${(b.rows ?? []).map(([k, v]) => `<tr><td style="padding:9px 12px 9px 0;border-bottom:1px solid ${c.line};font:14px ${BRAND.bodyFont};color:${c.muted};width:40%">${esc(k)}</td><td style="padding:9px 0;border-bottom:1px solid ${c.line};font:600 14px ${BRAND.bodyFont};color:${c.text}">${esc(v)}</td></tr>`).join('')}</table>`;
    case 'quote': return `<div style="margin:16px 0;padding:12px 16px;border-left:4px solid ${c.accent};background:${c.paper};font:15px/1.5 ${BRAND.bodyFont};color:${c.text}">${esc(b.text)}</div>`;
    case 'small': return `<p style="margin:12px 0;font:13px/1.5 ${BRAND.bodyFont};color:${c.muted}">${esc(b.text)}</p>`;
    default: return `<p style="margin:12px 0;font:16px/1.55 ${BRAND.bodyFont};color:${c.text}">${esc(b.text)}</p>`;
  }
}
function textOf(b: Block): string {
  if (b.kind === 'button') return `${b.text}: ${b.href}`;
  if (b.kind === 'facts') return (b.rows ?? []).map(([k, v]) => `${k}: ${v}`).join('\n');
  if (b.kind === 'h') return `\n${(b.text ?? '').toUpperCase()}`;
  return b.text ?? '';
}
/** A white-label store's look for its renters' emails (its name, colour and address; nothing of Ajar). */
export interface StoreBrand { name: string; color: string; origin: string }
export function render(d: EmailDoc, origin: string, store?: StoreBrand | null): Rendered {
  if (store) return renderStore(d, store);
  const legal = legalLine(d.address), more = d.footer ?? [];
  const footer = [
    BRAND.nameLine, esc(legal), ...more.map(esc),
    d.category === 'marketing' && d.unsubscribeUrl ? `<a href="${esc(d.unsubscribeUrl)}" style="color:${c.muted}">Unsubscribe with one click</a>` : d.category === 'staff' ? 'You get this because you are on the Ajar team.' : 'You get this because of your Ajar account or request.'
  ];
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(d.subject)}</title></head>
<body style="margin:0;background:${c.paper}"><div style="display:none;max-height:0;overflow:hidden">${esc(d.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${c.paper}"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="padding:0 0 12px"><a href="${esc(origin)}" style="text-decoration:none"><img src="${esc(origin)}/brand/ajar-wordmark-mail.png" width="102" height="48" alt="Ajar" style="display:block;border:0"></a></td></tr>
<tr><td style="background:${c.card};border:1px solid ${c.line};border-top:5px solid ${c.accent};border-radius:14px;padding:26px 24px">
${CONTENT_START}<h1 style="margin:0 0 6px;font:700 24px/1.25 ${BRAND.font};color:${c.ink}">${esc(d.heading)}</h1>
${d.blocks.map(block).join('\n')}${CONTENT_END}
<p style="margin:22px 0 0;font:15px ${BRAND.bodyFont};color:${c.text}">The Ajar team</p>
</td></tr>
<tr><td style="padding:18px 6px;font:12px/1.6 ${BRAND.bodyFont};color:${c.muted}">${footer.join('<br>')}<br><a href="${esc(origin)}" style="color:${c.muted}">${BRAND.domain}</a></td></tr>
</table></td></tr></table></body></html>`;
  const text = [d.heading, '', ...d.blocks.map(textOf), '', 'The Ajar team', '', BRAND.nameLine, legal, ...more, ...(d.category === 'marketing' && d.unsubscribeUrl ? [`Unsubscribe: ${d.unsubscribeUrl}`] : []), origin].join('\n');
  return { subject: d.subject, html, text, category: d.category, ...(d.unsubscribeUrl ? { unsubscribe_url: d.unsubscribeUrl } : {}) };
}

function renderStore(d: EmailDoc, s: StoreBrand): Rendered {
  const name = esc(s.name), accent = /^#[0-9a-fA-F]{6}$/.test(s.color) ? s.color : c.ink;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(d.subject)}</title></head>
<body style="margin:0;background:#F6F6F4"><div style="display:none;max-height:0;overflow:hidden">${esc(d.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F6F6F4"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="padding:0 4px 16px;font:700 22px ${BRAND.bodyFont};color:${accent}"><a href="${esc(s.origin)}" style="text-decoration:none;color:${accent}">${name}</a></td></tr>
<tr><td style="background:#FFFFFF;border:1px solid #E4E4E0;border-top:5px solid ${accent};border-radius:14px;padding:26px 24px">
${CONTENT_START}<h1 style="margin:0 0 6px;font:700 24px/1.25 ${BRAND.bodyFont};color:#1F2A27">${esc(d.heading)}</h1>
${d.blocks.map(block).join('\n')}${CONTENT_END}
<p style="margin:22px 0 0;font:15px ${BRAND.bodyFont};color:#1F2A27">${name}</p>
</td></tr>
<tr><td style="padding:18px 6px;font:12px/1.6 ${BRAND.bodyFont};color:#5F6B67">You get this because of your account or rental with ${name}.<br><a href="${esc(s.origin)}" style="color:#5F6B67">${esc(s.origin.replace(/^https:\/\//, ''))}</a></td></tr>
</table></td></tr></table></body></html>`;
  const text = [d.heading, '', ...d.blocks.map(textOf), '', s.name, '', `You get this because of your account or rental with ${s.name}.`, s.origin].join('\n');
  return { subject: d.subject, html, text, category: d.category };
}
