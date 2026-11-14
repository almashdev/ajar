'use client';
import { ErrorRecover } from '@/lib/client-error/Recover';

// Any page that failed: reloads once by itself when a reload fixes it (a page of an older deploy, a busy server render;
// release 46 port), otherwise the person reloads.
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <main className="wrap" style={{ padding: '64px 16px', textAlign: 'center' }}><ErrorRecover error={error} reset={reset} className="stack" /></main>;
}
