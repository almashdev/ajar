'use client';
import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import type { PhotoFrom } from '@/features/feed/types';
import { Gallery } from './Gallery';

/** Every photo of a shop item that the shop's own website has, in the gallery of the listing pages, with the credit under it. Each
 *  loads from the shop's own address; one that does not load is left out. With none left, `children` stands there: the example. */
export function SitePhotos({ title, photos, from, mine, children }: { title: string; photos: string[]; from: PhotoFrom | null; /** where the shop asks us to take them off */ mine: string; children: ReactNode }) {
  const [bad, setBad] = useState<string[]>([]), all = photos.filter((p) => !bad.includes(p));
  if (!all.length || !from) return <>{children}</>;
  return (
    <Gallery title={title} photos={all.map((src, i) => ({ src, alt: all.length > 1 ? `${title}, photo ${i + 1} of ${all.length}` : title }))} whole onFail={(p) => setBad((x) => (x.includes(p) ? x : [...x, p]))}>
      <figcaption data-testid="photo-credit"><span>Photo: <a href={from.url} rel="nofollow noopener" target="_blank">{from.name}</a></span><small><Link href={mine} rel="nofollow">Your photos? Remove them</Link></small></figcaption>
    </Gallery>
  );
}
