import Link from 'next/link';
import { asStaff } from '@/server/staff';
import { Table } from '@/features/staff/ui';
import { when } from '@/lib/format';

interface A { id: number; at: string; kind: string; summary: string; url: string | null; actor: string | null }
export default async function Activity() {
  const rows = await asStaff<A[]>('staff_read', 'activity');
  return (<><h1>Activity</h1><Table head={['When', 'What', 'Who']} rows={rows.map((a) => [when(a.at), a.url ? <Link key="l" href={a.url}>{a.summary}</Link> : a.summary, a.actor ?? 'Site'])} /></>);
}
