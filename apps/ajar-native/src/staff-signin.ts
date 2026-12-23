// Staff sign-in in the app: pure helpers (no React Native import, so they run under node --test). The server side is
// src/server/mobile-views/staff-signin.ts in the site.
export const PROBLEM: Record<string, string> = {
  state: 'The sign-in took too long or was opened in another tab. Start again.', assertion: 'The sign-in could not be confirmed. Start again.',
  mismatch: 'That sign-in was not started on this phone. Start again.', none: 'Start the sign-in on this phone first.'
};
export type Callback = { code: string; state: string } | { problem: string };
/** What came back at https://ajar.rent/app/staff-callback (or ajar://app/staff-callback), or null for another link. */
export function readCallback(url: string | null | undefined): Callback | null {
  const m = /^(?:https:\/\/(?:www\.)?ajar\.rent\/app\/staff-callback|ajar:\/\/\/?app\/staff-callback)\?([^#]*)/.exec(url ?? '');
  if (!m) return null;
  const q = new URLSearchParams(m[1]);
  const code = q.get('code'), state = q.get('state'), problem = q.get('problem');
  if (problem) return { problem: Object.hasOwn(PROBLEM, problem) ? problem : 'assertion' };
  if (code && state && /^[A-Za-z0-9_.-]{20,3000}$/.test(code) && /^[A-Za-z0-9_-]{10,64}$/.test(state)) return { code, state };
  return { problem: 'assertion' };
}
export type Pending = { verifier: string; state: string; at: number };
/** A started sign-in is good for 10 minutes, like the server's flow. */
export function pendingFor(raw: string | null, cb: { state: string }, now = Date.now()): { ok: true; verifier: string } | { ok: false; problem: 'none' | 'mismatch' | 'state' } {
  let p: Pending | null = null;
  try { p = raw ? (JSON.parse(raw) as Pending) : null; } catch { p = null; }
  if (!p || typeof p.verifier !== 'string' || typeof p.state !== 'string' || typeof p.at !== 'number') return { ok: false, problem: 'none' };
  if (now - p.at > 10 * 60_000) return { ok: false, problem: 'state' };
  return p.state === cb.state ? { ok: true, verifier: p.verifier } : { ok: false, problem: 'mismatch' };
}
