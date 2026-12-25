import { headers } from 'next/headers';
import { env } from '@/lib/env';
import { turnstileOn } from '@/lib/own-page';

// The Turnstile widget for public forms. Drawn only when both keys are set (src/server/human.ts); the script carries the page's nonce.
export async function Turnstile() {
  // read when the page is drawn (a dotted NEXT_PUBLIC_ read is fixed at build time, and the image is built without keys)
  const siteKey = env('NEXT_PUBLIC_TURNSTILE_SITE_KEY');
  if (!siteKey || !turnstileOn(env)) return null;
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (<><script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer nonce={nonce} /><div className="cf-turnstile" data-sitekey={siteKey} /></>);
}
