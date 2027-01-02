import { api } from '@/lib/db/repo';
import { appUrl } from '@/lib/env';
import { currentAccount } from '@/server/account';

// A confirmed rental as a calendar file: the pickup and the return as all-day events (or the hours of an hourly
// rental), with the link back to the rental. No address or contact details: those stay in the rental's messages.
export const dynamic = 'force-dynamic';
interface V { role: string; back?: { back_by: string } | null; request: { id: string; number: string; status: string; title: string; start_date: string; end_date: string; hours: string | null; start_at: string | null } }
const esc = (t: string) => t.replace(/[\;,]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
const ymd = (d: string) => d.replace(/-/g, '');
const next = (d: string) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10).replace(/-/g, ''); };
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const a = await currentAccount();
  if (!a || !/^[0-9a-f-]{36}$/.test(id)) return new Response('Not found', { status: 404 });
  const v = await api<V | null>('request_view', { account_id: a.id, id });
  if (!v || !['confirmed', 'active'].includes(v.request.status)) return new Response('Not found', { status: 404 });
  const r = v.request, url = `${appUrl()}/account/requests/${r.id}`, now = stamp(new Date());
  const ev = (uid: string, summary: string, start: string, end: string, allDay: boolean) => ['BEGIN:VEVENT', `UID:${uid}@ajar.rent`, `DTSTAMP:${now}`, allDay ? `DTSTART;VALUE=DATE:${start}` : `DTSTART:${start}`, allDay ? `DTEND;VALUE=DATE:${end}` : `DTEND:${end}`, `SUMMARY:${esc(summary)}`, `DESCRIPTION:${esc(`Rental ${r.number} on Ajar. Agree the time in the rental messages: ${url}`)}`, `URL:${url}`, 'END:VEVENT'];
  const events = r.hours && r.start_at
    ? ev(`${r.id}-slot`, `${v.role === 'lister' ? 'Hand over' : 'Pick up'}: ${r.title}`, stamp(new Date(r.start_at)), stamp(new Date(new Date(r.start_at).getTime() + Number(r.hours) * 3_600_000)), false)
    : [...ev(`${r.id}-pickup`, `${v.role === 'lister' ? 'Hand over' : 'Pick up'}: ${r.title}`, ymd(r.start_date), next(r.start_date), true), ...ev(`${r.id}-return`, `${v.role === 'lister' ? 'Get back' : 'Return'}${v.back ? ` by ${v.back.back_by.replace(/\.$/, '')}` : ''}: ${r.title}`, ymd(r.end_date), next(r.end_date), true)];
  const body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Ajar//Rentals//EN', 'CALSCALE:GREGORIAN', ...events, 'END:VCALENDAR'].join('\r\n') + '\r\n';
  return new Response(body, { headers: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': `attachment; filename="ajar-${r.number}.ics"`, 'cache-control': 'private, no-store' } });
}
