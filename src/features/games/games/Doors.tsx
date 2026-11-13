'use client';
import { useEffect, useRef, useState } from 'react';
import type { GameProps } from '../types';

// Pick a door (Ajar's own game: a door left ajar). Three doors; whichever is picked swings open on the prize the
// database drew. With reduced motion it opens at once.
export default function Doors({ prize, reduced, onReveal }: GameProps) {
  const [picked, setPicked] = useState<number | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  function pick(i: number) {
    if (picked !== null) return;
    setPicked(i);
    timers.current.push(setTimeout(onReveal, reduced ? 600 : 1500));
  }
  return (
    <div className="ajg-stage">
      <div className="doors">
        {[0, 1, 2].map((i) => (
          <button type="button" key={i} className={picked === i ? 'open' : ''} onClick={() => pick(i)} disabled={picked !== null} aria-label={`Open door ${i + 1} of 3`} data-testid={i === 0 ? 'game-action' : `game-door-${i + 1}`}>
            {picked === i ? prize.short : i + 1}
          </button>
        ))}
      </div>
      <p className="ajg-live" aria-live="polite">{picked !== null ? <>Door {picked + 1} opens on <b>{prize.label}</b></> : 'Pick a door. Every door opens on a prize.'}</p>
    </div>
  );
}
