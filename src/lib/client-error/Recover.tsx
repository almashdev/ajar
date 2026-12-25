'use client';
import { useEffect } from 'react';
import { recoverInBrowser } from '@almash/kit/client-error';

/** The body of an error page: loads fresh once by itself when that fixes it (kit client-error: never again for 10 minutes), else offers the button. */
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
