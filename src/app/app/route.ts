import { currentAccount } from '@/server/account';
import { currentStaff } from '@/server/staff';
import { appUrl } from '@/lib/env';

// Where the store app opens: a signed-in customer goes to their account, a signed-in staff member to the staff
// portal, anyone else to the home page. One app for every role.
export const dynamic = 'force-dynamic';
export async function GET() {
  const a = await currentAccount().catch(() => null);
  const to = a ? '/account' : (await currentStaff().catch(() => null)) ? '/staff' : '/';
  return Response.redirect(`${appUrl()}${to}`, 302);
}
