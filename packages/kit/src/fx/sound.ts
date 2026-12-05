// Game sound: synthesised with the Web Audio API (no audio files to ship or cache). Starts only after a tap or key
// press (browsers require it), is on by default, and one mute choice is kept per browser for every brand's games.
// Pure helpers (notes, mute store) are unit tested; the audio itself runs only in a browser.

export type Cue = 'tick' | 'tap' | 'whoosh' | 'thud' | 'coin' | 'win' | 'lose' | 'reveal';

/** Notes of each cue: [frequency Hz, start s, length s, wave, gain]. Short, soft, never above 0.2 gain. */
export const CUES: Record<Cue, ReadonlyArray<readonly [number, number, number, OscillatorType, number]>> = {
  tick: [[1400, 0, 0.03, 'square', 0.04]],
  tap: [[520, 0, 0.06, 'triangle', 0.09]],
  whoosh: [[240, 0, 0.25, 'sawtooth', 0.03], [480, 0.05, 0.2, 'sawtooth', 0.025]],
  thud: [[90, 0, 0.14, 'sine', 0.18]],
  coin: [[988, 0, 0.07, 'square', 0.06], [1319, 0.07, 0.25, 'square', 0.06]],
  win: [[523, 0, 0.12, 'triangle', 0.12], [659, 0.1, 0.12, 'triangle', 0.12], [784, 0.2, 0.12, 'triangle', 0.12], [1047, 0.3, 0.4, 'triangle', 0.14]],
  lose: [[330, 0, 0.16, 'sine', 0.1], [247, 0.14, 0.3, 'sine', 0.1]],
  reveal: [[660, 0, 0.1, 'triangle', 0.1], [880, 0.09, 0.28, 'triangle', 0.1]],
};

const KEY = 'almash.fx.mute';
type Store = Pick<Storage, 'getItem' | 'setItem'>;
const listeners = new Set<(muted: boolean) => void>();

/** Whether the visitor muted game sound (kept in localStorage; private mode keeps it for this page only). */
let session = false;
export function isMuted(store: Store | undefined = safe()): boolean {
  try { return store?.getItem(KEY) === '1' || session; } catch { return session; }
}
export function setMuted(muted: boolean, store: Store | undefined = safe()): void {
  session = muted;
  try { store?.setItem(KEY, muted ? '1' : '0'); if (!muted) session = false; } catch { /* private mode */ }
  listeners.forEach((f) => f(muted));
}
/** Subscribe to mute changes (for the MuteButton); returns the unsubscribe. */
export function onMute(f: (muted: boolean) => void): () => void { listeners.add(f); return () => { listeners.delete(f); }; }
function safe(): Storage | undefined { try { return typeof localStorage === 'undefined' ? undefined : localStorage; } catch { return undefined; } }

let ctx: AudioContext | null = null;
/** Play a cue. Does nothing when muted, before a user gesture has unlocked audio, or where audio is missing. */
export function play(cue: Cue): void {
  if (isMuted() || typeof window === 'undefined') return;
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx ??= new AC();
    if (ctx.state === 'suspended') void ctx.resume();
    if (ctx.state !== 'running') return;
    const t0 = ctx.currentTime;
    for (const [f, at, len, wave, gain] of CUES[cue]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = wave; o.frequency.setValueAtTime(f, t0 + at);
      g.gain.setValueAtTime(0.0001, t0 + at);
      g.gain.exponentialRampToValueAtTime(gain, t0 + at + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
      o.connect(g).connect(ctx.destination);
      o.start(t0 + at); o.stop(t0 + at + len + 0.02);
    }
  } catch { /* audio is a nicety, never an error */ }
}

/** A short buzz on phones that support it; respects reduced motion (a buzz is motion). */
export function buzz(ms = 12): void {
  try {
    if (typeof navigator === 'undefined' || !navigator.vibrate) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || ['reduced', 'off'].includes(document.documentElement.dataset.motion ?? '')) return;
    navigator.vibrate(ms);
  } catch { /* none */ }
}
