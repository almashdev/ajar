import 'server-only';
import { appUrl } from '@/lib/env';
import { pageFaults } from '@/features/pay/page-faults';

/** Once a day: the card page as a visitor gets it. A script from an address we do not know, or a protection that went missing between
 *  our server and the visitor, fails the job, and the failed job tells the Admins. */
export async function watchPayPage(): Promise<unknown> {
  if (!appUrl().startsWith('https://')) return { skipped: 'not a public site' };
  const r = await fetch(`${appUrl()}/pay/00000000-0000-4000-8000-000000000000`, { redirect: 'follow', cache: 'no-store', signal: AbortSignal.timeout(15_000) });
  const faults = pageFaults(r.headers, await r.text(), new URL(appUrl()).host);
  if (faults.length) throw new Error(`The card page changed: ${faults.join('; ')}`.slice(0, 280));
  return { checked: 1 };
}
