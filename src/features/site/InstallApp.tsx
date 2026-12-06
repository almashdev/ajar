'use client';
import { useEffect, useState } from 'react';

// Registers the service worker and offers "Install the Ajar app" where the browser allows it (row 121). Inside the
// native app shell nothing is shown. On iPhone and iPad, Share then Add to Home Screen does the same.
type Prompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
export function InstallApp() {
  const [ask, setAsk] = useState<Prompt | null>(null);
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (document.documentElement.dataset.shell) return;
    if ('serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    const on = (e: Event) => { e.preventDefault(); setAsk(e as Prompt); };
    const ok = () => setDone(true);
    window.addEventListener('beforeinstallprompt', on); window.addEventListener('appinstalled', ok);
    return () => { window.removeEventListener('beforeinstallprompt', on); window.removeEventListener('appinstalled', ok); };
  }, []);
  if (done) return <p className="small">Ajar is on your home screen.</p>;
  if (!ask) return null;
  return <p><button type="button" className="btn btn--ghost btn--sm ghost sm" data-testid="install-app" onClick={() => { void ask.prompt().then(() => ask.userChoice).then((c) => { if (c.outcome === 'accepted') setDone(true); setAsk(null); }); }}>Install the Ajar app</button></p>;
}
