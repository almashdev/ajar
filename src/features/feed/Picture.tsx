'use client';
import { useEffect, useRef, useState, type ImgHTMLAttributes } from 'react';
import { exampleTag } from '@/features/item/words';
import type { Img } from './types';

const REFER = 'strict-origin-when-cross-origin' as const;
/** How long a photo may take once the browser asks for it: a shop's website that never answers would leave the card empty and the
 *  page loading. A lazy photo is asked for when it comes near the screen. */
const WAIT_MS = 12_000;
/** A photo that may stand on another website. It is asked for with our address (never hidden), and `onFail` hears when it does not
 *  load, also when that happened before the page was ready to listen. */
export function Photo({ onFail, alt, ...img }: Omit<ImgHTMLAttributes<HTMLImageElement>, 'onError'> & { src: string; alt: string; onFail?: () => void }) {
  const ref = useRef<HTMLImageElement>(null), fail = useRef(onFail);
  useEffect(() => { fail.current = onFail; });
  useEffect(() => {
    const x = ref.current;
    if (!fail.current || !x || x.naturalWidth) return;
    let t: ReturnType<typeof setTimeout> | undefined, again: HTMLImageElement | undefined;
    const start = () => { t ??= setTimeout(() => {
      if (x.naturalWidth || again?.naturalWidth) return;
      // stops the requests: a picture taken off the page, or the preload link React wrote for it, still holds the end of loading up
      for (const l of document.querySelectorAll<HTMLLinkElement>('link[rel=preload][as=image]')) if (l.href === x.src) l.remove();
      if (again) again.onerror = null;
      again?.removeAttribute('src'); x.removeAttribute('src');
      fail.current?.();
    }, WAIT_MS); };
    const near = new IntersectionObserver(([e]) => { if (e?.isIntersecting) start(); });
    if (x.complete) {
      // a lazy picture some browsers call complete, and a failed one, look the same: one more try tells
      again = new Image(); again.referrerPolicy = REFER; again.onerror = () => fail.current?.(); again.src = img.src; start();
    } else if (x.loading === 'lazy') near.observe(x); else start();
    return () => { near.disconnect(); clearTimeout(t); if (again) again.onerror = null; };
  }, [img.src]);
  return <img ref={ref} alt={alt} decoding="async" referrerPolicy={REFER} onError={onFail} {...img} />;
}
/** The picture of a card, with what has to be said about it. A real photo that does not load becomes the example, and says so. */
export function Picture({ img, eager, tag }: { img: Img; eager?: boolean; /** said instead: "Sponsored" */ tag?: string }) {
  const [failed, setFailed] = useState(false), x: Img = failed && img.fallback ? { ...img.fallback, example: true } : img, says = tag ?? (x.example ? exampleTag(x.src) : x.credit);
  return (
    <><Photo key={x.src} src={x.src} alt={x.alt} width={400} height={400} loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : undefined} onFail={img.fallback && !failed ? () => setFailed(true) : undefined} />
      {says ? <span className="fc-tag">{says}</span> : null}</>
  );
}
