import 'server-only';
import { onRequestError } from '@/instrumentation';
import { Refusal } from '@/lib/db/repo';

/** The app's own fault, kept as a site error (one To do per error, read by self-healing). The app gets every error as an
 *  answer in plain words, so Next.js never reports it. A refusal written for people is not a fault; a page that a raw
 *  database error stops is ("friendly" is the kit's code for one it put into plain words). */
export async function keepAppError(e: unknown, req: Request): Promise<void> {
  if (e instanceof Refusal && !(e.code === 'friendly' && req.method === 'GET')) return;
  await onRequestError(e, { path: new URL(req.url).pathname });
}
