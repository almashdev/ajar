import Link from 'next/link';
import { AppleRelayNote } from '@almash/kit/forms/relay-note';
import { AuthShell } from '@/features/account/AuthShell';
import { Form } from '@/features/forms/Form';
import { sendLink } from '@/server/actions/auth';

import { brandedMeta } from '@/server/store';
export const generateMetadata = brandedMeta('Reset your password');
export default function Reset() {
  return (
    <AuthShell title="Reset your password" lead="We email you a link to choose a new one.">
      <Form action={sendLink} submit="Email me the link"><input type="hidden" name="kind" value="reset" /><label className="field"><span>Email</span><input id="rp-email" type="email" name="email" autoComplete="email" required /></label><AppleRelayNote inputId="rp-email" /></Form>
      <p><Link href="/sign-in">Back to sign in</Link></p>
    </AuthShell>
  );
}
