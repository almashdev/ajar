import Link from 'next/link';
import { asStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { when } from '@/lib/format';
import { AppAlertsCard } from '@/features/push/AppAlertsCard';

interface Alert { id: string; tier: string; title: string; body: string | null; url: string; created_at: string; read_at: string | null }
export default async function Alerts() {
  const rows = await asStaff<Alert[]>('staff_read', 'alerts');
  return (
    <>
      <h1>Alerts</h1>
      <AppAlertsCard />
      {rows.some((a) => !a.read_at) ? <Do name="alert_read" label="Mark all as read" variant="ghost sm" /> : null}
      <Table head={['Alert', 'Level', 'Raised', '']} empty="No alerts. Quiet is good."
        rows={rows.map((a) => [<span key="t"><Link href={a.url}>{a.title}</Link>{a.body ? <><br /><span className="small muted">{a.body}</span></> : null}</span>, <span key="l" className={`badge ${a.tier === 'urgent' ? 'bad' : 'warn'}`}>{a.tier}</span>, when(a.created_at), a.read_at ? 'Read' : <Do key="r" name="alert_read" values={{ id: a.id }} label="Mark read" variant="ghost sm" />])} />
    </>
  );
}
