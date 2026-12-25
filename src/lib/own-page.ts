// Pure checks behind the public forms (src/server/human.ts), unit tested.
type Get = { get(name: string): string | null };

/** The robot check runs only with both keys: with one of them it could never pass, and nobody could send a form. */
export const turnstileOn = (env: (k: string) => string | undefined): boolean => !!env('TURNSTILE_SECRET') && !!env('NEXT_PUBLIC_TURNSTILE_SITE_KEY');

/** Sent by a page of the host it arrived at: the browser names that host in Origin and says same-origin in Sec-Fetch-Site
 *  (older browsers leave the second one out). A program that sends neither is refused. */
export function fromOwnPage(h: Get): boolean {
  const host = (h.get('x-forwarded-host') ?? h.get('host') ?? '').toLowerCase(), site = h.get('sec-fetch-site');
  if (!host || (site && site.toLowerCase() !== 'same-origin')) return false;
  try { return new URL(h.get('origin') ?? '').host.toLowerCase() === host; } catch { return false; }
}
