import { asStaff } from '@/server/staff';
import { Do } from '@/features/staff/ui';
import { groupPerson } from '@almash/kit/alerts';
import { AlertList } from '@almash/kit/alerts/list';
import { OpenedSeen } from '@almash/kit/alerts/seen';
import { seeAlerts } from '@/server/actions/alert-seen';
import '@almash/kit/alerts/alert-list.css';
import { AppAlertsCard } from '@/features/push/AppAlertsCard';

interface Alert { id: string; code: string; tier: string; title: string; body: string | null; url: string; created_at: string; read_at: string | null }
export default async function Alerts() {
  const rows = await asStaff<Alert[]>('staff_read', 'alerts');
  return (
    <>
      <h1>Alerts</h1>
      <AppAlertsCard />
      {rows.some((a) => !a.read_at) ? <div className="alerts-all"><Do name="alert_read" label="Mark all as read" variant="ghost sm" /></div> : null}
      <OpenedSeen cards={groupPerson(rows).map((g) => g.lines.map((l) => l.id))} seen={seeAlerts}><AlertList items={rows} empty="No alerts. Quiet is good." acts={(g) => (g.unread ? <Do name="alert_read" values={{ ids: g.lines.map((l) => l.id).join(',') }} label="Mark read" variant="ghost sm" /> : <span className="small muted">Read</span>)} /></OpenedSeen>
    </>
  );
}
