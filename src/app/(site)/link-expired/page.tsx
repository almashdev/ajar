import Link from 'next/link';
import { Page } from '@/features/site/Page';

export const metadata = { title: 'This link has expired', robots: { index: false, follow: false } };
// Where an out-of-date email link lands: what happened and the one next step.
export default function LinkExpired() {
  return (
    <Page title="This link has expired" path="/link-expired" lead="Email links stop working after a while, to keep your account safe.">
      <p>Nothing is lost. Sign in, or ask for a new link, and your requests and listings are all there.</p>
      <p className="row"><Link className="btn btn--primary" href="/sign-in">Sign in</Link><Link className="btn btn--ghost ghost" href="/reset-password">Get a new link</Link><Link className="btn btn--ghost ghost" href="/contact">Contact the team</Link></p>
    </Page>
  );
}
