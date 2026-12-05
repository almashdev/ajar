'use client';
import { useEffect, useId, useRef } from 'react';
import { prettyDate } from './notes.ts';

// The menu link and the pop-up (from the reference build's whats-new, brand-neutral). The pop-up is a native modal dialog:
// the page behind is inert, Tab stays inside, Esc closes it and focus returns. It opens by itself once (autoOpen) and calls
// `onSeen(release)` the moment it opens so the brand records it; the link opens it again at any time.
export function WhatsNew({ release, date, summary, items, autoOpen, onSeen, className = 'aknew-link', okClass = 'aknew__ok' }: {
  release: string; date: string; summary: string; items: string[]; autoOpen: boolean;
  onSeen: (release: string) => void | Promise<unknown>; className?: string; okClass?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const open = () => { const d = ref.current; if (d && !d.open) d.showModal(); };
  const close = () => ref.current?.close();
  useEffect(() => {
    if (!autoOpen) return;
    open();
    void Promise.resolve(onSeen(release)).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpen, release]);
  return (
    <>
      <button type="button" className={className} onClick={open} data-testid="whats-new-link">What&apos;s new</button>
      <dialog ref={ref} className="aknew" aria-labelledby={title} data-testid="whats-new" data-release={release} onClick={(e) => { if (e.target === ref.current) close(); }}>
        <div className="aknew__card">
          <p className="aknew__kicker">{prettyDate(date)}</p>
          <h2 id={title} className="aknew__title">What&apos;s new</h2>
          <p className="aknew__summary">{summary}</p>
          <ul className="aknew__list">{items.map((t, i) => <li key={i}>{t}</li>)}</ul>
          <div className="aknew__actions"><button type="button" className={okClass} onClick={close} data-testid="whats-new-dismiss" autoFocus>Got it</button></div>
        </div>
      </dialog>
    </>
  );
}
