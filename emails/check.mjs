// The email preview test (owner rule: every email in this business's own brand). Renders every catalogue code with the
// sample data and fails on: a code in the catalogue without a template (or the reverse), another brand's name or
// colour, an owner's name, a missing Ajar header, legal line or text part, a long dash, an unfilled value, or a missing unsubscribe on marketing.
//   node --experimental-strip-types --no-warnings emails/check.mjs [--write]   (--write saves previews to emails/preview/)
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { TEMPLATES, renderEmail } from '../src/emails/templates.ts';
import { BRAND, FOREIGN_MARKS, legalLine } from '../src/emails/brand.ts';
import { joinDue } from '@almash/kit/email';
import { privateName } from '@almash/kit/src/seo/private-names.ts';

const cat = JSON.parse(readFileSync(new URL('./catalogue.json', import.meta.url), 'utf8'));
const problems = [];
const codes = new Set(cat.emails.map((e) => e.code));
for (const c of Object.keys(TEMPLATES)) if (!codes.has(c)) problems.push(`${c}: template is not in catalogue.json`);
for (const e of cat.emails) {
  if (!TEMPLATES[e.code]) { problems.push(`${e.code}: in the catalogue without a template`); continue; }
  const r = renderEmail(e.code, cat.sample, 'https://ajar.rent');
  const all = `${r.subject}\n${r.html}\n${r.text}`;
  for (const m of FOREIGN_MARKS) if (all.includes(m)) problems.push(`${e.code}: carries another brand's mark (${m})`);
  if (privateName(all)) problems.push(`${e.code}: names an owner (REQ-181)`);
  if (!r.html.includes('ajar-wordmark-mail.png') || !r.html.includes(BRAND.colors.accent) || !r.html.includes(BRAND.colors.ink)) problems.push(`${e.code}: not in the Ajar theme`);
  const legal = legalLine(['business_claim_invite', 'business_request_new'].includes(e.code) ? cat.sample.address : null);
  if (!r.html.includes(legal) || !r.text.includes(legal)) problems.push(`${e.code}: legal line missing`);
  if (all.includes(String.fromCharCode(0x2014)) || all.includes(String.fromCharCode(0x2013))) problems.push(`${e.code}: long dash`);
  if (/undefined|NaN|\[object/.test(all)) problems.push(`${e.code}: an unfilled value`);
  if (/[a-z]\.\.(?!\.)|\$ |GMT|\d{4}-\d{2}-\d{2}T/.test(`${r.subject}\n${r.text}`)) problems.push(`${e.code}: a double full stop, or a date or amount as the computer writes it`);
  if (r.category !== e.category) problems.push(`${e.code}: category ${r.category}, catalogue says ${e.category}`);
  if (r.category === 'marketing' && !r.unsubscribe_url) problems.push(`${e.code}: marketing without unsubscribe`);
  if (r.subject.length < 8 || r.subject.length > 90) problems.push(`${e.code}: subject length`);
  if (process.argv.includes('--write')) { mkdirSync(new URL('./preview/', import.meta.url), { recursive: true }); writeFileSync(new URL(`./preview/${e.code}.html`, import.meta.url), r.html); }
}
// the mailing address of Settings is in the legal line of every email once it is written, and of a store's never
for (const e of cat.emails) { const r = renderEmail(e.code, cat.sample, 'https://ajar.rent', null, '100 Sample Street, Toronto, Ontario M5V 0A0'); if (![r.html, r.text].every((x) => x.includes(', 100 Sample Street, Toronto, Ontario M5V 0A0.'))) problems.push(`${e.code}: the mailing address is not in the legal line`); }
const ask = renderEmail('business_request_new', cat.sample, 'https://ajar.rent');
if (![ask.html, ask.text].every((x) => x.includes('Sent by Ajar.') && x.includes('/api/unsubscribe/business?t=') && x.includes('Remove my business'))) problems.push('business_request_new: it must name Ajar and carry the removal link');
const inv = renderEmail('business_claim_invite', cat.sample, 'https://ajar.rent');
if (![inv.html, inv.text].every((x) => x.includes('Sent by Ajar.') && x.includes(cat.sample.contact) && x.includes('/api/unsubscribe/business?t='))) problems.push('business_claim_invite: the sender, the contact or the unsubscribe link is missing');
if (![inv.html, inv.text].every((x) => x.includes('a copy of the photos from your own website') && /\/claim\/[^"\s]+\?do=photos/.test(x)) || renderEmail('business_claim_invite', { ...cat.sample, photos: false }, 'https://ajar.rent').text.includes('Remove my photos')) problems.push('business_claim_invite: the way to remove the photos must show, and only when the page has photos');
// a white-label store's renter and account emails never name Ajar or carry its look (owner rule)
const store = { name: 'Sam Party Rentals', color: '#7A1FA2', origin: 'https://sams-party.ajar.rent' };
for (const e of cat.emails.filter((x) => /^(renter_|rent_request_(received|accepted|declined)|rent_offer_ready|rental_|account_)/.test(x.code))) {
  const r = renderEmail(e.code, cat.sample, store.origin, store);
  const all = `${r.subject}\n${r.html}\n${r.text}\n${r.sms ?? ''}`;
  if (/Ajar|ajar-wordmark|Almash/.test(all.replace(/https:\/\/sams-party\.ajar\.rent/g, ''))) problems.push(`${e.code}: a store email names Ajar`);
  if (!all.includes(store.name)) problems.push(`${e.code}: a store email does not carry the store's name`);
}
// emails that are due together arrive as one, in Ajar's look; sign-in, money and papers never do (REQ-136)
const mail = (code, brand) => { const r = renderEmail(code, cat.sample, brand?.origin ?? 'https://ajar.rent', brand); return { to: 'sam@example.test', attempts: 0, ...r }; };
const one = joinDue([mail('rent_request_received'), mail('rent_request_accepted'), mail('account_sign_in_link'), mail('renter_payment_receipt')]);
if (one.length !== 3 || one[0].of.length !== 2 || one[0].row.html.split('ajar-wordmark-mail.png').length !== 2 || one[0].row.html.split('</h1>').length !== 3) problems.push('two emails that are due together are not one email');
if (joinDue([mail('rent_request_received'), mail('rent_request_accepted', store)]).length !== 2) problems.push('a store email is joined with one of ours');
if (problems.length) { console.log(problems.join('\n')); console.log(`EMAIL CHECK FAILED: ${problems.length}`); process.exit(1); }
console.log(`emails ok: ${cat.emails.length} templates in the Ajar theme`);
