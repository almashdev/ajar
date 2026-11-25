import { signOutPost } from '@almash/kit/investor';
import { investorDeps } from '@/server/investor';

export const dynamic = 'force-dynamic';
export const POST = (req: Request): Promise<Response> => signOutPost(investorDeps(), req);
