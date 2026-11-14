// Per-section fallbacks (from the reference platform's release 46): a page that reads several things at once shows each
// section it could read, and a short note where one read failed, instead of one failed read taking down the whole page.
/** The value of a read, or the fallback when it fails (the error is logged by id, never shown). */
export async function settle<T>(read: Promise<T>, fallback: T, what = 'section'): Promise<T> {
  try { return await read; } catch (e) { console.error(`[page] ${what} could not load: ${e instanceof Error ? e.name : 'error'}`); return fallback; }
}
/** Same, with a flag the page uses to show "This part could not load" in that section. */
export async function settled<T>(read: Promise<T>, what = 'section'): Promise<{ ok: true; value: T } | { ok: false; value: null }> {
  try { return { ok: true, value: await read }; } catch (e) { console.error(`[page] ${what} could not load: ${e instanceof Error ? e.name : 'error'}`); return { ok: false, value: null }; }
}
