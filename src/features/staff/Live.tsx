'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

// Lists and detail pages update without a reload: a quiet refresh every 30 seconds while the tab is visible and
// nobody is typing.
export function Live({ seconds = 30 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => {
      const el = document.activeElement;
      if (document.visibilityState === 'visible' && !(el && ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) && !document.querySelector('details.act[open]')) router.refresh();
    }, seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}
