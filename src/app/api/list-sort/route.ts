import { listSortRoute } from '@almash/kit/list';
import { saveSort } from '@/server/list-sorts';
import { currentStaff } from '@/server/staff';

// The sort a staff member picks above a list (REQ-112): theirs only, kept for every device.
export const dynamic = 'force-dynamic';
export const POST = listSortRoute({ who: async () => (await currentStaff())?.id ?? null, save: saveSort });
