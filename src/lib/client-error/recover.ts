// What a crashed page does by itself (from the reference platform's release 46, lib/client-error/recover.ts). A page of
// an older deploy (a tab left open across a release: a server action or a script the new build does not have) and a
// server render that could not finish both fail the same way, and a reload fixes both. The page reloads once, by
// itself, at most once a minute per tab (sessionStorage), so a real outage never loops. No imports: unit tested in Node.

export const RECOVER_KEY = 'almash-error-reload';
/** A page of an older deploy: a server action, a script or a stylesheet the new build does not have. */
export const STALE_BUILD = /Failed to find Server Action|Server Action .* was not found|UnrecognizedActionError|older or newer deployment|ChunkLoadError|Loading (CSS )?chunk|Failed to load chunk|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|An unexpected response was received from the server/i;
/** The server could not finish the page (React 441 in production, or the network dropped the answer). */
export const SERVER_RENDER = /Minified React error #441|Server Components render|Failed to fetch|NetworkError|Load failed|Connection closed/i;

export type Recovery = 'reload' | 'none';
/** Whether this crash is one a reload fixes, given when this tab last reloaded for one (ms, 0 for never). */
export function recoveryFor(e: { message?: string; digest?: string } | null | undefined, lastReloadAt: number, now: number): Recovery {
  const m = String(e?.message ?? '');
  if (!(STALE_BUILD.test(m) || SERVER_RENDER.test(m) || (!!e?.digest && /omitted in production|#441/.test(m)))) return 'none';
  return now - lastReloadAt < 60_000 ? 'none' : 'reload';
}

/** In the browser: reload the page once (fresh) when the crash is one a reload fixes; true when it is reloading. */
export function recoverInBrowser(e: { message?: string; digest?: string }): boolean {
  if (typeof window === 'undefined') return false;
  let last = 0;
  try { last = Number(window.sessionStorage.getItem(RECOVER_KEY)) || 0; } catch { /* private mode: once per page */ }
  if (recoveryFor(e, last, Date.now()) !== 'reload') return false;
  try { window.sessionStorage.setItem(RECOVER_KEY, String(Date.now())); } catch { /* nothing kept */ }
  window.setTimeout(() => window.location.reload(), 1200);
  return true;
}

/** A server action or chunk of an older deploy met outside the error page (an event handler, an effect, a promise nobody
 *  awaited): the page reloads once instead of failing; true when it is reloading. */
export function reloadIfStale(e: unknown): boolean {
  const m = e instanceof Error ? `${e.name} ${e.message}` : String(e ?? '');
  return STALE_BUILD.test(m) && recoverInBrowser({ message: m });
}
