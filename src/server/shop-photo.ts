import 'server-only';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { photoCache } from '@almash/kit/supply/photo-cache';
import { appUrl } from '@/lib/env';

async function resize(body: Uint8Array, width: number): Promise<Uint8Array> {
  const { default: sharp } = await import('sharp');
  return sharp(body, { limitInputPixels: 50_000_000 }).rotate().resize({ width, height: width, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#fff' }).jpeg({ quality: 76, mozjpeg: true }).toBuffer();
}

let cache: ReturnType<typeof photoCache> | null = null;
/** Kept in the container's own temporary space, 400 MB at most: it fills again by itself after a release. */
export function shopPhoto(url: string, width: number): Promise<Uint8Array | null> {
  cache ??= photoCache({ dir: join(tmpdir(), 'shop-photos'), userAgent: `Ajar photo reader (+${appUrl()}/photo-credits)`, referer: `${appUrl()}/`, resize, allowPrivate: process.env.APP_ENV === 'test' });
  return cache(url, width);
}
