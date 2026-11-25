import { signInPost } from '@almash/kit/investor';
import { investorDeps } from '@/server/investor';

// The investor sign-in form: emails a one-time link (kit investor; the same answer for any address).
export const dynamic = 'force-dynamic';
export const POST = (req: Request): Promise<Response> => signInPost(investorDeps(), req);
