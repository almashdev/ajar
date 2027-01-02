'use client';
import { useEffect } from 'react';
import { describeThrown } from '@almash/kit/client-error';

// Once in the root layout, so on every page of every role: an error no error page caught (a press, a promise, a page that differs from what
// the server sent) goes to /api/client-error, as Boook does. That route keeps only a crash of our own code. At most 3 for each page load.
export function ReportErrors() {
  useEffect(() => {
    let sent = 0;
    const report = (message: string, stack?: string) => {
      if (sent++ >= 3) return;
      try { navigator.sendBeacon?.('/api/client-error', new Blob([JSON.stringify({ path: window.location.pathname, message: message.slice(0, 300), stack: (stack ?? '').slice(0, 2000) })], { type: 'application/json' })); } catch { /* never in the way of the page */ }
    };
    const onError = (e: ErrorEvent) => report(e.message, (e.error as Error | null)?.stack);
    const onReject = (e: PromiseRejectionEvent) => report(describeThrown(e.reason), (e.reason as Error | null)?.stack);
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onReject);
    return () => { window.removeEventListener('error', onError); window.removeEventListener('unhandledrejection', onReject); };
  }, []);
  return null;
}
