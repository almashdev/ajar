import { dropActAs } from '@/server/account';

// A look at a member's account that ran out: the cookie goes, and the Admin is back in the staff portal. It changes nothing else.
export const dynamic = 'force-dynamic';
export async function GET() {
  await dropActAs();
  return new Response(null, { status: 307, headers: { location: '/staff/accounts', 'cache-control': 'no-store' } });
}
