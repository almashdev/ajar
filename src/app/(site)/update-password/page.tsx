import { AuthShell } from '@/features/account/AuthShell';
import { Form } from '@/features/forms/Form';
import { updatePassword } from '@/server/actions/auth';

import { brandedMeta } from '@/server/store';
export const generateMetadata = brandedMeta('Choose a new password');
export default async function Update({ searchParams }: { searchParams: Promise<{ token?: string; new?: string }> }) {
  const sp = await searchParams, token = sp.token ?? '';
  return (
    <AuthShell title={sp.new ? 'Choose a password' : 'Choose a new password'}>
      {sp.new ? <p className="note ok" role="status">Your email is confirmed. Choose a password to finish your account.</p> : null}
      <Form action={updatePassword} submit="Save and sign in"><input type="hidden" name="token" value={token} />
        <label className="field"><span>{sp.new ? 'Password' : 'New password'}</span><input type="password" name="password" autoComplete="new-password" minLength={10} required /><small>At least 10 characters.</small></label></Form>
    </AuthShell>
  );
}
