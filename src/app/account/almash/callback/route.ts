import { almash } from '@/server/almash-login';

export const dynamic = 'force-dynamic';
export const GET = (req: Request) => almash.callback(req);
