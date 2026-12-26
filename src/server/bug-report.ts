import 'server-only';
import { createBugReportRoute } from '@almash/kit/bug-report/route';
import { repo } from '@/lib/db/repo';
import { appUrl } from '@/lib/env';
import { SCHEMA_MARKER } from '@/lib/schema-marker';
import { storage } from '@/integrations/storage';
import { withinLimit } from './account';
import { kitCall } from './bug-guide';
import { currentStaff } from './staff';

// Report a bug, on the website and in the phone app (kit bug-report, REQ-112): the pictures go out in the background, one request
// each, and the report follows by itself. All of it is kept in the private storage under bug-reports/<report>/, with names made here.
// The database's refusals come with their code, and the kit's route turns those into an answer the person reads.
export const bugReport = createBugReportRoute({
  staff: async () => currentStaff(), origin: appUrl(), portals: ['staff'], schema: SCHEMA_MARKER,
  put: (path, bytes, mime) => storage().put(path, bytes, mime),
  drop: (path) => storage().delete(path),
  create: async (who, report) => ({ ok: true, number: (await kitCall<{ number: string }>('bug_report_create', { p_by: who.id, p: { ...report, portal: 'staff' } })).number }),
  rpc: async (fn, args) => (await repo()).rpc(fn, args),
  room: (who) => withinLimit('bug-shot', 60, '1 hour', who.id)
});
