/** True when the card processor (or the way to it) failed, as opposed to a bank that said no: a server error, too many
 *  requests, our own keys refused, a timeout or a lost connection. */
export function isOutage(e: unknown): boolean {
  const status = (e as { status?: unknown } | null)?.status;
  if (typeof status === 'number' && status > 0) return status >= 500 || status === 429 || status === 401 || status === 403 || status === 408;
  if (!(e instanceof Error)) return false;
  return e instanceof TypeError || /^(Abort|Timeout)Error$/.test(e.name) || /fetch failed|network|timed? ?out|ECONN|ENOTFOUND|EAI_AGAIN|socket hang up/i.test(e.message);
}
