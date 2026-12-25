'use client';
import { usePhotoGate } from '@almash/kit/leads/gate';

/** The photos of a listing. All of them are in the page; the ones after the free photos ask for a phone number on a tap. */
export function Photos({ photos, open = false, children }: { photos: Array<{ src: string; alt: string }>; /** never ask: the lister's own page */ open?: boolean; children?: React.ReactNode }) {
  const gate = usePhotoGate(open ? 0 : photos.length), first = photos.findIndex((_, i) => gate.locked(i));
  const all = () => gate.show(first, () => undefined);
  return (
    <div className="gallery">
      {children}
      {photos.map((p, i) => <img key={p.src} src={p.src} alt={p.alt} width={i ? 300 : 900} height={i ? 300 : 675} loading={i ? 'lazy' : 'eager'} {...(gate.locked(i) ? { className: 'gl-locked', onClick: all } : {})} />)}
      {first > 0 ? <button type="button" className="btn ghost sm gl-all" onClick={all}>See all {photos.length} photos</button> : null}
      {gate.box}
    </div>
  );
}
