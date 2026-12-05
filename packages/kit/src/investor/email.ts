// The investor portal's emails (kit investor/), rendered by the server in the business's own branding: its name, its
// colours, its logo and its footer, never another business's. Queued through app.investor (sql/investor-portal.sql.tmpl).
import { longDate } from './library.ts';

export interface InvestorBrand {
  /** The business's name, as its customers see it */
  name: string;
  /** The site's origin, https://... */
  origin: string;
  /** Brand colour for the header band and the button, and the text colour on it */
  accent: string;
  accentText?: string;
  /** Absolute https URL of the logo (PNG or SVG), shown in the header band */
  logoUrl?: string;
  /** The legal line of the footer (company and address) */
  footer: string;
  /** Where investors reply (shown in the footer) */
  contactEmail?: string;
}
export interface InvestorEmail { subject: string; html: string; text: string }
export type InvestorEmailKind =
  | { kind: 'sign_in'; link: string }
  | { kind: 'invite'; link: string; name: string }
  | { kind: 'document_updated'; name: string; title: string; section: string; version: number; date: string; link: string };

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const first = (n: string): string => n.trim().split(/\s+/)[0] || 'there';
const color = (c: string | undefined, d: string): string => (c && /^#[0-9a-f]{3,8}$/i.test(c) ? c : d);

function layout(b: InvestorBrand, o: { preheader: string; heading: string; paragraphs: string[]; button: { label: string; href: string }; after?: string }): string {
  const accent = color(b.accent, '#111827'), on = color(b.accentText, '#ffffff');
  const logo = b.logoUrl && /^https:\/\//.test(b.logoUrl) ? `<img src="${esc(b.logoUrl)}" alt="${esc(b.name)}" height="32" style="display:block;height:32px;border:0">` : `<span style="font:700 20px/1.2 Arial,sans-serif;color:${on}">${esc(b.name)}</span>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(o.heading)}</title></head>
<body style="margin:0;padding:0;background:#f4f4f5">
<span style="display:none;max-height:0;overflow:hidden">${esc(o.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:10px;overflow:hidden">
<tr><td style="background:${accent};padding:18px 24px">${logo}</td></tr>
<tr><td style="padding:24px;font:16px/1.55 Arial,sans-serif;color:#111827">
<!--almash:content--><h1 style="font:700 22px/1.3 Arial,sans-serif;margin:0 0 12px">${esc(o.heading)}</h1>
${o.paragraphs.map((p) => `<p style="margin:0 0 14px">${esc(p)}</p>`).join('\n')}
<p style="margin:20px 0"><a href="${esc(o.button.href)}" style="display:inline-block;background:${accent};color:${on};padding:12px 20px;border-radius:8px;font-weight:700;text-decoration:none">${esc(o.button.label)}</a></p>
${o.after ? `<p style="margin:0 0 14px;font-size:14px;color:#4b5563">${esc(o.after)}</p>` : ''}<!--/almash:content-->
</td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid #e5e7eb;font:13px/1.5 Arial,sans-serif;color:#6b7280">${esc(b.name)} investor portal${b.contactEmail ? ` &middot; ${esc(b.contactEmail)}` : ''}<br>${esc(b.footer)}</td></tr>
</table></td></tr></table></body></html>`;
}
function text(b: InvestorBrand, lines: string[]): string {
  return `${lines.join('\n\n')}\n\n--\n${b.name} investor portal${b.contactEmail ? ` (${b.contactEmail})` : ''}\n${b.footer}\n`;
}

export function investorEmail(b: InvestorBrand, e: InvestorEmailKind): InvestorEmail {
  if (e.kind === 'sign_in') {
    const subject = `Your sign-in link for the ${b.name} investor portal`;
    const p = ['Use the button to sign in. The link works once and for 30 minutes.', 'If you did not ask for it, you can ignore this email: nobody can sign in without it.'];
    return { subject, html: layout(b, { preheader: 'Sign in with one tap. The link works for 30 minutes.', heading: 'Sign in to your investor portal', paragraphs: p, button: { label: 'Sign in', href: e.link } }), text: text(b, ['Sign in to your investor portal', ...p, e.link]) };
  }
  if (e.kind === 'invite') {
    const subject = `Your ${b.name} investor portal is ready`;
    const p = [`Hello ${first(e.name)},`, `Your investor portal has the ${b.name} business plan, financial forecast, pitch deck and feature decks, and what each release added. Each new document or new version is emailed to you as it is added.`, 'The button signs you in. It works once, for 3 days; after that, ask for a new link on the sign-in page.'];
    return { subject, html: layout(b, { preheader: 'Your documents and updates in one place.', heading: 'Your investor portal is ready', paragraphs: p, button: { label: 'Open my portal', href: e.link } }), text: text(b, [subject, ...p, e.link]) };
  }
  const change = e.version === 1 ? 'New document' : 'New version';
  const subject = `${change}: ${e.title}`;
  const p = [`Hello ${first(e.name)},`, `${e.section}: ${e.title}, version ${e.version}, updated ${longDate(e.date) || e.date}.`, 'Open it in your investor portal. Documents open through a private link that works for 5 minutes.'];
  return { subject, html: layout(b, { preheader: `${e.section}, version ${e.version}. Open it in your investor portal.`, heading: subject, paragraphs: p, button: { label: 'Open the document', href: e.link } }), text: text(b, [subject, ...p, e.link]) };
}
