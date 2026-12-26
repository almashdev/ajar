// What the daily look at the card page checks (0229): only scripts we know, and the protections still in place.
const SCRIPT_HOSTS = ['static.airwallex.com', 'checkout.airwallex.com', 'static-demo.airwallex.com', 'checkout-demo.airwallex.com', 'applepay.cdn-apple.com', 'challenges.cloudflare.com'];
const known = (host: string, own: string) => host === own || SCRIPT_HOSTS.includes(host);

export function pageFaults(headers: Headers, html: string, own: string): string[] {
  const out: string[] = [], csp = headers.get('content-security-policy') ?? '';
  const part = (name: string) => csp.split(';').map((x) => x.trim()).find((x) => x.startsWith(`${name} `)) ?? '';
  if (!part('script-src').includes("'nonce-")) out.push('scripts are not limited to ours');
  if (/'unsafe-inline'|'unsafe-eval'|\s\*(\s|$)/.test(part('script-src'))) out.push('scripts from anywhere are allowed');
  for (const u of part('script-src').match(/https:\/\/[^\s;]+/g) ?? []) if (!known(u.slice(8).split('/')[0]!, own)) out.push(`scripts are allowed from ${u}`);
  if (part('frame-ancestors') !== "frame-ancestors 'none'") out.push('another site can show the page in a frame');
  if (!headers.get('strict-transport-security')) out.push('the browser is not told to stay on https');
  if (headers.get('x-content-type-options') !== 'nosniff') out.push('file types can be guessed');
  for (const m of html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/g)) {
    const host = /^(?:https?:)?\/\/([^/]+)/.exec(m[1]!)?.[1];
    if (host && !known(host, own)) out.push(`a script from ${host}`);
  }
  return [...new Set(out)];
}
