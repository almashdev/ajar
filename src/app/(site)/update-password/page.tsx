import { AuthShell } from '@/features/account/AuthShell';
import { Form } from '@/features/forms/Form';
import { updatePassword } from '@/server/actions/auth';

import { brandedMeta } from '@/server/store';
export const generateMetadata = brandedMeta('Choose a new password');
export default async function Update({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const token = (await searchParams).token ?? '';
  return (
    <AuthShell title="Choose a new password">
      <Form action={updatePassword} submit="Save and sign in"><input type="hidden" name="token" value={token} />
        <label className="field"><span>New password</span><input type="password" name="password" autoComplete="new-password" minLength={10} required /><small>At least 10 characters.</small></label></Form>
    </AuthShell>
  );
}
