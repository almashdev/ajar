import 'server-only';
import { headers } from 'next/headers';
import { verifyTurnstile } from '@almash/kit/src/security/turnstile.ts';
import { env } from '@/lib/env';
import { fromOwnPage, turnstileOn } from '@/lib/own-page';
import { appCall } from '@/server/app-context';

/** Did a person send this public form from our own page? With both Turnstile keys the robot check decides. Without them (the
 *  widget cannot show) the form works for requests from our own pages only; the hidden field and the rate limits of each form
 *  apply either way. The store app has no page to check: its own, tighter limits are in src/server/mobile-views/public. */
export async function human(fd: FormData): Promise<boolean> {
  if (appCall()) return true;
  if (turnstileOn(env)) return verifyTurnstile({ secret: env('TURNSTILE_SECRET'), token: String(fd.get('cf-turnstile-response') ?? '') });
  return fromOwnPage(await headers());
}
