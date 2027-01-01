import 'server-only';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { photoCache } from '@almash/kit/supply/photo-cache';
import { api } from '@/lib/db/repo';
import { appUrl } from '@/lib/env';

// only the picture formats a website shows as a photo, told by the first bytes: no SVG or anything else reaches the library
const isPhoto = (b: Uint8Array) => { const h = Buffer.from(b.subarray(0, 16)).toString('latin1'); return h.startsWith('\xff\xd8\xff') || h.startsWith('\x89PNG') || h.startsWith('GIF8') || (h.startsWith('RIFF') && h.slice(8, 12) === 'WEBP') || /^....ftyp(avif|avis)/s.test(h); };

async function resize(body: Uint8Array, width: number): Promise<Uint8Array | null> {
  if (!isPhoto(body)) return null;
  const { default: sharp } = await import('sharp');
  return sharp(body, { limitInputPixels: 25_000_000 }).timeout({ seconds: 10 }).rotate().resize({ width, height: width, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#fff' }).jpeg({ quality: 76, mozjpeg: true }).toBuffer();
}

/** The database counts the answers and forgets an address that stays bad (0260). */
function tell(url: string, answer: 'ok' | 'gone' | 'refused') { api('source_photo_answer', { url, answer }).catch(() => { /* the next answer counts */ }); }

let cache: ReturnType<typeof photoCache> | null = null;
/** The server's folder for copies stays after a release; a computer without it uses temporary space. */
const KEEP = '/data/copies';
/** A business's website photo, read once and kept (400 MB at most). */
export function shopPhoto(url: string, width: number): Promise<Uint8Array | null> {
  cache ??= photoCache({ dir: join(existsSync(KEEP) ? KEEP : tmpdir(), 'site-photos'), userAgent: `Ajar photo reader (+${appUrl()}/photo-credits)`, referer: `${appUrl()}/`, resize, onAnswer: tell, allowPrivate: process.env.APP_ENV === 'test' });
  return cache(url, width);
}
