import { appHandoff, confirmPage } from '@/server/mobile-views/staff-signin';

// The end of the store app's staff sign-in (src/server/mobile-views/staff-signin.ts). The proxy refuses a cross-site POST.
export const dynamic = 'force-dynamic';
export const GET = (req: Request) => confirmPage(req);
export const POST = (req: Request) => appHandoff(req);
