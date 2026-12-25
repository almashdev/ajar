import { examplePhoto } from '../examples/match.ts';
import type { FeedRow, Img, PhotoFrom } from './types.ts';

/** "Photo: Sample Tents": the credit of a photo that loads from a shop's own website. */
export const creditOf = (from: Pick<PhotoFrom, 'name'>): string => `Photo: ${from.name}`;
/** The picture of a card: the real photo of the thing at `src`, else an example of its kind. A photo of another website keeps an
 *  example behind it, and names its shop when the card does not (picture and credit change together: Picture.tsx). */
export function pictureOf(r: FeedRow, src: string | null): Img | null {
  const ex = src && r.src === 'listing' ? null : examplePhoto(r);
  if (!src) return ex ? { src: ex.small, alt: ex.alt, example: true } : null;
  return { src, alt: r.photo_alt || r.title, example: r.src === 'car' && !!r.photo?.startsWith('/'), ...(r.photo_from && r.photo_from.name !== r.by ? { credit: creditOf(r.photo_from) } : {}), ...(ex ? { fallback: { src: ex.small, alt: ex.alt } } : {}) };
}
