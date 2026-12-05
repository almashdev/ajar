'use client';
import { useEffect, useRef } from 'react';
import { play, type Cue } from './sound.ts';
import { rose } from './alert-sound.ts';

/** A soft cue when the portal's count of things waiting goes up (new alert, chat or lead). Pass the count the server
 *  rendered; the page refreshes itself (the live poll), the count changes and this plays once. Silent on first load,
 *  when the count falls, when muted (MuteButton) and until the person has tapped or pressed a key in the page. */
export function AlertSound({ count, cue = 'reveal' }: { count: number; cue?: Cue }) {
  const prev = useRef<number | null>(null);
  useEffect(() => {
    if (rose(prev.current, count)) play(cue);
    prev.current = count;
  }, [count, cue]);
  return null;
}
