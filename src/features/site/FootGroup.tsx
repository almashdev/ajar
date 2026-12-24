'use client';
import { useId, useState } from 'react';

// One footer column. On a phone it is a heading that opens; the links are always in the HTML, so search engines and a
// wide screen see all of them.
export function FootGroup({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="fg" data-open={open || undefined}>
      <h2><span className="fg-t">{title}</span><button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>{title}</button></h2>
      <div className="fg-body" id={id}>{children}</div>
    </div>
  );
}
