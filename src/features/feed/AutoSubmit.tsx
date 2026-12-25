'use client';
import { useEffect } from 'react';
/** A filter chosen from a list applies at once; the button stays for a page without JavaScript and for the price fields. */
export function AutoSubmit({ form }: { form: string }) {
  useEffect(() => {
    const f = document.getElementById(form) as HTMLFormElement | null;
    const go = (e: Event) => { if (e.target instanceof HTMLSelectElement) f?.requestSubmit(); };
    f?.addEventListener('change', go);
    return () => f?.removeEventListener('change', go);
  }, [form]);
  return null;
}
