// Small CSV reading and writing, pure. Reading takes a file or cells pasted from a spreadsheet (commas, semicolons or
// tabs). Writing keeps a cell that a spreadsheet would run as a formula as plain text.

import { amountText } from '@almash/kit/native-app/typing';

/** The rows of a CSV or pasted text. Quotes, doubled quotes and line breaks inside quotes are kept. */
export function parseCsv(text: string): string[][] {
  const s = text.replace(/^\uFEFF/, '');
  const first = s.split(/\r?\n/, 1)[0] ?? '';
  const sep = first.includes('\t') ? '\t' : first.split(';').length > first.split(',').length ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"' && cell.trim() === '') { quoted = true; cell = ''; }
    else if (c === sep) { row.push(cell.trim()); cell = ''; }
    else if (c === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows.filter((r) => r.some((x) => x !== ''));
}
export const csvCell = (v: unknown): string => {
  const t = String(v ?? ''), safe = /^[=+\-@\t\r]/.test(t) && !/^-?\d+(\.\d+)?$/.test(t) ? `'${t}` : t;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export const toCsv = (rows: unknown[][]): string => rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

// the columns of the listing spreadsheet, with the other names people use for them
export const LISTING_COLUMNS = ['title', 'description', 'category', 'condition', 'area', 'price_day', 'price_week', 'price_month', 'min_days', 'units', 'rules', 'pickup_postal'] as const;
const ALIAS: Record<string, (typeof LISTING_COLUMNS)[number]> = { name: 'title', item: 'title', details: 'description', price: 'price_day', 'price per day': 'price_day', 'day price': 'price_day', 'price per week': 'price_week', 'week price': 'price_week', 'price per month': 'price_month',
  'month price': 'price_month', 'shortest rental': 'min_days', 'minimum days': 'min_days', quantity: 'units', 'how many': 'units', qty: 'units', city: 'area', 'pickup area': 'area', 'postal code': 'pickup_postal' };
export interface ListingRows { rows: Array<Record<string, string>>; unknown: string[]; error?: string }
/** The rows of a listing spreadsheet: the first line names the columns, in any order; columns we do not know are reported. */
export function listingRows(text: string, max: number): ListingRows {
  const all = parseCsv(text);
  if (all.length < 2) return { rows: [], unknown: [], error: 'Add a first line with the column names and one line per item.' };
  const key = (h: string) => { const k = h.toLowerCase().replace(/\(.*\)/, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim(), u = k.replace(/ /g, '_'); return (LISTING_COLUMNS as readonly string[]).includes(u) ? u : ALIAS[k] ?? null; };
  const heads = all[0]!.map(key);
  if (!heads.includes('title')) return { rows: [], unknown: [], error: 'There is no "title" column. The first line must name the columns.' };
  if (all.length - 1 > max) return { rows: [], unknown: [], error: `Add up to ${max} items at a time. This has ${all.length - 1}.` };
  const rows = all.slice(1).map((r) => Object.fromEntries(heads.flatMap((h, i): Array<[string, string]> => (h && r[i] ? [[h, h.startsWith('price') ? amountText(r[i]!) : r[i]!]] : []))));
  return { rows, unknown: all[0]!.filter((h, i) => h && !heads[i]) };
}
/** A title from a photo's file name: "cordless-drill_2.jpg" is "Cordless drill". Empty when the name says nothing. */
export function titleFromFile(name: string): string {
  const t = name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_.]+/g, ' ').replace(/\s*\(?\d+\)?$/, '').replace(/\s+/g, ' ').trim();
  return /^(img|dsc|dscn|dscf|pxl|photo|image|picture|screenshot|whatsapp image)?\s*\d*$/i.test(t) || /\d{6,}/.test(t) || t.length < 3 ? '' : t.charAt(0).toUpperCase() + t.slice(1, 90);
}
