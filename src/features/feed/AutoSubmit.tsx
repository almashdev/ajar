'use client';
import { useEffect } from 'react';
/** The filter line in a browser with JavaScript: a choice outside the panel applies at once, empty fields stay out of the
 *  address, and an open panel closes with Escape, with its Close button or by a press beside it. Without it the buttons do the same. */
export function AutoSubmit({ form }: { form: string }) {
  useEffect(() => {
    const f = document.getElementById(form) as HTMLFormElement | null, bar = f?.closest('.feed-bar');
    const go = (e: Event) => { if (e.target instanceof HTMLSelectElement && !e.target.closest('details')) f?.requestSubmit(); };
    const tidy = (e: FormDataEvent) => { for (const [k, v] of [...e.formData]) if (v === '') e.formData.delete(k); };
    const open = () => [...(bar?.querySelectorAll<HTMLDetailsElement>('details[open]') ?? [])];
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') for (const d of open()) { d.open = false; d.querySelector('summary')?.focus(); } };
    const press = (e: MouseEvent) => {
      const t = e.target as Element, close = t.closest('[data-close]');
      if (t.closest('.df-pop, .df-scrim')) return; // the calendar is drawn beside the page, and belongs to the panel
      for (const d of open()) if (close ? d.contains(close) : t === d || !d.contains(t)) { d.open = false; if (close) d.querySelector('summary')?.focus(); }
    };
    f?.addEventListener('change', go); f?.addEventListener('formdata', tidy); document.addEventListener('keydown', key); document.addEventListener('click', press);
    return () => { f?.removeEventListener('change', go); f?.removeEventListener('formdata', tidy); document.removeEventListener('keydown', key); document.removeEventListener('click', press); };
  }, [form]);
  return null;
}
