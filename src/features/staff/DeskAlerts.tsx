'use client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { AlertSound, MuteButton, rose } from '@almash/kit/fx';

// A new alert or a chat that waits: a soft sound (the kit's AlertSound, silent until the person has clicked once and when
// muted) and, when the person allowed it, a message from the computer while the tab is in the background.
const NONE = 'none';
const permission = () => (typeof Notification === 'undefined' ? NONE : Notification.permission);
let tell: (() => void) | null = null;
const watch = (f: () => void) => { tell = f; return () => { tell = null; }; };
export function DeskAlerts({ count }: { count: number }) {
  const state = useSyncExternalStore(watch, permission, () => NONE), prev = useRef<number | null>(null), router = useRouter(), [asked, setAsked] = useState(false);
  useEffect(() => {
    if (rose(prev.current, count) && document.visibilityState === 'hidden' && permission() === 'granted') {
      try {
        const n = new Notification('Ajar staff', { body: count === 1 ? 'One thing needs you now.' : `${count} things need you now.`, tag: 'ajar-staff', icon: '/brand/ajar-mark.svg' });
        n.onclick = () => { window.focus(); router.push('/staff'); n.close(); };
      } catch { /* a phone browser that only lets a service worker notify: the alerts page has phone alerts */ }
    }
    prev.current = count;
  }, [count, router]);
  return (
    <div className="side-alerts"><AlertSound count={count} /><MuteButton /><span>Sound for new alerts</span>
      {state === 'default' ? <button type="button" onClick={() => void Notification.requestPermission().then(() => { setAsked(true); tell?.(); })} data-testid="desk-alerts-on">Turn on desktop alerts</button> : null}
      {state === 'denied' || (asked && state === 'default') ? <span role="status">Desktop alerts stay off until this browser allows notifications for this site.</span> : null}
      {state === 'granted' ? <span>Desktop alerts are on.</span> : null}
    </div>
  );
}
