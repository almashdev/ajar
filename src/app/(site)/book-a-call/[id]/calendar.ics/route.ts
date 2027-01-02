import { buildIcs } from '@almash/kit/src/calendar/ics.ts';
import { api } from '@/lib/db/repo';
import { appUrl } from '@/lib/env';
import { boot, setting } from '@/server/site';
import type { Booked } from '../page';

// The booked call as a calendar file. It names no person and no number.
export const dynamic = 'force-dynamic';
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, m = /^[0-9a-f-]{36}$/.test(id) ? await api<Booked | null>('meeting', { id }) : null;
  if (!m || m.status !== 'booked') return new Response('Not found', { status: 404 });
  const url = `${appUrl()}/book-a-call/${m.id}`;
  return new Response(buildIcs({ method: 'PUBLISH', uid: `${m.id}@ajar.rent`, sequence: 0, start: new Date(m.starts_at), end: new Date(m.ends_at), summary: 'Call with the Ajar team', description: `We call the number you gave. To cancel: ${url}`, organizer: { name: 'Ajar', email: setting(await boot(), 'support_email', 'help@ajar.rent') }, prodId: '-//Ajar//Calls//EN' }),
    { headers: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': 'attachment; filename="ajar-call.ics"', 'cache-control': 'private, no-store' } });
}
