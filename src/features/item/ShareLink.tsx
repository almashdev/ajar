'use client';
import { useState } from 'react';
import { ShareButton } from '@/features/app-shell/ShareButton';

/** Share on the website: the browser's own share sheet where there is one, else the link is copied. In the store app the app's own button. */
export function ShareLink({ title, path }: { title: string; path: string }) {
  const [said, setSaid] = useState('');
  const go = async () => {
    const url = new URL(path, location.origin).toString();
    try { if (navigator.share) await navigator.share({ title, url }); else { await navigator.clipboard.writeText(url); setSaid('Link copied'); } }
    catch (e) { if ((e as Error).name !== 'AbortError') setSaid('Copy the address of this page to share it'); }
  };
  return <><button type="button" className="btn btn--ghost ghost sm web-only" onClick={() => void go()} data-testid="share">Share</button><ShareButton title={title} path={path} /><span className="small web-only" role="status">{said}</span></>;
}
