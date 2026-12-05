// Search Console and Bing Webmaster verification (kit 0.1.7): the slot every site has, filled from the server's
// environment, so verifying a property is pasting a value, never a code change. Either method works:
// - the meta tag: GOOGLE_SITE_VERIFICATION (the content of Google's <meta name="google-site-verification">),
//   BING_SITE_VERIFICATION (msvalidate.01); searchVerification() goes in the root layout's metadata.verification.
// - the file: GOOGLE_VERIFICATION_FILE (the file name Google gives, for example google1a2b3c4d5e6f7a8b.html) and
//   BING_SITE_AUTH (the user code of BingSiteAuth.xml); verificationFile() answers them in the proxy before the app.
// A domain property (a DNS TXT record at Cloudflare) needs neither.

type Env = Readonly<Record<string, string | undefined>>;
const clean = (v: string | undefined) => (v ?? '').trim().replace(/[^A-Za-z0-9_.=-]/g, '');

/** For Next's `metadata.verification`: only the values that are set. */
export function searchVerification(env: Env): { google?: string; other?: Record<string, string> } | undefined {
  const google = clean(env.GOOGLE_SITE_VERIFICATION), bing = clean(env.BING_SITE_VERIFICATION);
  if (!google && !bing) return undefined;
  return { ...(google ? { google } : {}), ...(bing ? { other: { 'msvalidate.01': bing } } : {}) };
}

/** The verification file for this path when it is the one configured, else null (the request goes on as usual). */
export function verificationFile(pathname: string, env: Env): Response | null {
  const file = clean(env.GOOGLE_VERIFICATION_FILE).replace(/^\/+/, '');
  if (file && /^google[0-9a-z]+\.html$/i.test(file) && pathname === `/${file}`) {
    return new Response(`google-site-verification: ${file}`, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
  }
  const bing = clean(env.BING_SITE_AUTH);
  if (bing && pathname === '/BingSiteAuth.xml') {
    return new Response(`<?xml version="1.0"?>\n<users>\n\t<user>${bing}</user>\n</users>\n`, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
  }
  return null;
}
