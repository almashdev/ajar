'use client';
import { useEffect, useState } from 'react';
import { isMuted, onMute, setMuted } from './sound.ts';

/** The sound switch every game shows: a 44px button, announced as "Sound on/off", kept per browser. Style it with
 *  .fx-mute (motion.css); the brand sets colours through the variables there. */
export function MuteButton({ className = '' }: { className?: string }) {
  const [muted, set] = useState(false);
  useEffect(() => { set(isMuted()); return onMute(set); }, []);
  return (
    <button type="button" className={`fx-mute ${className}`.trim()} aria-pressed={!muted} aria-label={muted ? 'Sound off. Turn sound on' : 'Sound on. Turn sound off'}
      onClick={() => setMuted(!muted)} data-testid="fx-mute">
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 9v6h4l5 4V5L8 9H4z" />
        {muted ? <path d="M17 9l5 6M22 9l-5 6" /> : <path d="M16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12" />}
      </svg>
    </button>
  );
}
