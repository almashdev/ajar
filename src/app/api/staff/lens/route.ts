import { lensStaff } from '@/server/lens';

// Lens for Admin and Marketing (REQ-112): reads and the Watch page actions. The database checks the role again.
export const dynamic = 'force-dynamic';
export const GET = lensStaff.GET;
export const POST = lensStaff.POST;
