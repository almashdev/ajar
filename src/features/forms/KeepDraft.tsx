'use client';
import { useEffect, useRef, useState } from 'react';

// What a visitor typed stays in this browser while they sign in, and comes back with them. It never goes into the
// address of a page, and it is dropped after two hours or when the form is sent.
const HOURS = 2, SKIP = /^(cf-turnstile|website$)/;
const keyOf = (id: string) => `ajar:draft:${id}`;
export function KeepDraft({ id }: { id: string }) {
  const at = useRef<HTMLSpanElement>(null);
  const [back, setBack] = useState(false);
  useEffect(() => {
    const form = at.current?.closest('form');
    if (!form) return;
    const fields = () => [...form.elements].filter((e): e is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement => 'name' in e && !!(e as HTMLInputElement).name && (e as HTMLInputElement).type !== 'hidden' && !SKIP.test((e as HTMLInputElement).name));
    try {
      const d = JSON.parse(localStorage.getItem(keyOf(id)) ?? 'null') as { at: number; v: Record<string, string> } | null;
      if (d && Date.now() - d.at < HOURS * 3_600_000) {
        for (const f of fields()) if (d.v[f.name]) f.value = d.v[f.name]!;
        setBack(Object.values(d.v).some(Boolean));
      } else localStorage.removeItem(keyOf(id));
    } catch { /* no storage in this browser: the form still works */ }
    const save = () => { try { localStorage.setItem(keyOf(id), JSON.stringify({ at: Date.now(), v: Object.fromEntries(fields().map((f) => [f.name, f.value])) })); } catch { /* the same */ } };
    form.addEventListener('input', save);
    return () => form.removeEventListener('input', save);
  }, [id]);
  return <span ref={at} role="status" className="small muted">{back ? 'We kept what you typed. Check it and send.' : ''}</span>;
}
export function DropDraft({ id }: { id: string }) {
  useEffect(() => { try { localStorage.removeItem(keyOf(id)); } catch { /* nothing was kept */ } }, [id]);
  return null;
}
