'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

// Lists and detail pages update without a reload: a quiet refresh every 30 seconds while the tab is visible and
// nobody is typing, and every two minutes in the background, so a sound or a desktop alert can call the person back. Never while the error panel is shown: a failing page is not sent back to a busy server every beat
// (ddfd7354).
export function Live({ seconds = 30 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    let beat = 0;
    const t = setInterval(() => {
      beat += 1;
      const el = document.activeElement;
      if ((document.visibilityState === 'visible' || beat % 4 === 0) && !(el && ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) && !document.querySelector('details.act[open]') && !document.querySelector('[data-testid="error-panel"]')) router.refresh();
    }, seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}
