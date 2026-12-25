'use client';
import { useRef, useState, type KeyboardEvent } from 'react';
import Link from 'next/link';
import type { Example } from '@/features/examples/match';
import { Photo } from '@/features/feed/Picture';
import type { PhotoFrom } from '@/features/feed/types';
import { EXAMPLE } from './words';

// The pictures of a shop item: every photo of the shop's own website, else an example of the kind. Each photo loads from the
// shop's own address and opens large; without JavaScript it opens there. One that does not load is left out, and when none
// is left the example stands in its place.
export function Gallery({ title, photos, from, mine, example }: { title: string; photos: string[]; from: PhotoFrom | null; /** where the shop asks us to take them off */ mine: string; example: Example | null }) {
  const [bad, setBad] = useState<string[]>([]), [at, setAt] = useState<string | null>(null), box = useRef<HTMLDialogElement>(null);
  const all = photos.filter((p) => !bad.includes(p)), n = all.length, i = Math.max(all.indexOf(at ?? ''), 0);
  if (!n || !from) return (
    <figure className="ip-ph">{example ? <><img src={example.src} alt={example.alt} width={1200} height={900} fetchPriority="high" /><figcaption data-testid="example-photo"><b>{EXAMPLE}</b>{example.credit ? <small>{example.credit.url ? <a href={example.credit.url} rel="noopener nofollow" target="_blank">{example.credit.text}</a> : example.credit.text}</small> : null}</figcaption></> : null}</figure>);
  const fail = (p: string) => () => setBad((x) => (x.includes(p) ? x : [...x, p]));
  const alt = (k: number) => (n > 1 ? `${title}, photo ${k + 1} of ${n}` : title);
  const step = (d: number) => setAt(all[(i + d + n) % n]!);
  const keys = (e: KeyboardEvent) => { if (n > 1 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); step(e.key === 'ArrowLeft' ? -1 : 1); } };
  const credit = <span>Photo: <a href={from.url} rel="nofollow noopener" target="_blank">{from.name}</a></span>;
  const open = (p: string, k: number, big: boolean) => (
    <a key={p} href={p} target="_blank" rel="nofollow noopener" aria-haspopup="dialog" onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); setAt(p); box.current?.showModal(); }}>
      <Photo src={p} alt={alt(k)} width={big ? 1200 : 160} height={big ? 900 : 160} loading={big ? 'eager' : 'lazy'} fetchPriority={big ? 'high' : undefined} onFail={fail(p)} /></a>);
  return (
    <figure className="ip-ph" data-testid="site-photos">
      <div className="ip-big">{open(all[0]!, 0, true)}</div>
      {n > 1 ? <div className="ip-thumbs" role="group" aria-label="More photos">{all.slice(1).map((p, k) => open(p, k + 1, false))}</div> : null}
      <figcaption>{credit}<small><Link href={mine} rel="nofollow">Your photos? Remove them</Link></small></figcaption>
      <dialog ref={box} className="ip-view" aria-label={`Photos of ${title}`} onKeyDown={keys} onClose={() => setAt(null)} onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
        {at ? <div className="ip-view-in">
          <Photo key={all[i]} src={all[i]!} alt={alt(i)} onFail={fail(all[i]!)} />
          <div className="ip-view-bar">{credit}{n > 1 ? <span aria-live="polite">{i + 1} of {n}</span> : null}
            <span className="row">{n > 1 ? <><button type="button" className="btn btn--ghost btn--sm ghost sm" onClick={() => step(-1)}>Previous</button><button type="button" className="btn btn--ghost btn--sm ghost sm" onClick={() => step(1)}>Next</button></> : null}
              <button type="button" className="btn btn--primary btn--sm sm" onClick={() => box.current?.close()}>Close</button></span></div>
        </div> : null}
      </dialog>
    </figure>
  );
}
