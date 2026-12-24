'use client';
import { useEffect } from 'react';
import { recoverInBrowser, reloadIfStale } from './recover';

// Mounted once in the root layout: a server action or chunk of an older deploy met in an event handler or a promise
// reloads the page once instead of failing (recover.ts).
export function StaleBuildListener() {
  useEffect(() => {
    const onError = (ev: ErrorEvent) => { reloadIfStale(ev.error ?? ev.message); };
    const onRejection = (ev: PromiseRejectionEvent) => { reloadIfStale(ev.reason); };
    addEventListener('error', onError);
    addEventListener('unhandledrejection', onRejection);
    return () => { removeEventListener('error', onError); removeEventListener('unhandledrejection', onRejection); };
  }, []);
  return null;
}

/** The body of an error page: reloads once by itself when a reload fixes it, else offers the button. */
export function ErrorRecover({ error, reset, className }: { error: Error & { digest?: string }; reset: () => void; className?: string }) {
  useEffect(() => { recoverInBrowser(error); }, [error]);
  return (
    <div className={className} role="alert" data-testid="error-panel">
      <h1>This page did not load</h1>
      <p>It may have been open across an update, or the server was busy. Reload the page to try again.</p>
      <p><button type="button" className="btn btn--primary" onClick={() => { reset(); window.location.reload(); }}>Reload the page</button></p>
    </div>
  );
}
