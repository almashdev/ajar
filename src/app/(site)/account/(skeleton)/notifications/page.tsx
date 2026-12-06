import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { requireAccount } from '@/server/account';
import { Form } from '@/features/forms/Form';
import { notifySave } from '@/server/actions/prefs';

// Notification preferences: each kind of notice by channel (email, phone alert, text), quiet hours, and at once or in
// one daily or weekly email. Security, agreements, money and bookings are locked on.
export const metadata = privateMeta('Notifications');
interface T { code: string; label: string; help: string; locked: boolean; email: boolean; push: boolean; text: boolean }
interface V { frequency: string; quiet_on: boolean; quiet_from: string; quiet_until: string; has_phone: boolean; has_app: boolean; types: T[] }
export default async function NotificationsPage() {
  const a = await requireAccount('/account/notifications');
  const v = await api<V>('notify_prefs', { account_id: a.id });
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>Notifications</h1>
      <p className="muted">Choose how we reach you. Every notice also shows under <Link href="/account/updates">Updates</Link>, whatever you choose here.</p>
      <Form action={notifySave} submit="Save my choices" busyText="Saving" testId="notify-form">
        <div className="table-scroll"><table className="prefs" data-testid="notify-table">
          <thead><tr><th scope="col">Notice</th><th scope="col">Email</th><th scope="col">Phone alert</th><th scope="col">Text</th></tr></thead>
          <tbody>{v.types.map((t) => (
            <tr key={t.code}>
              <th scope="row"><input type="hidden" name="type" value={t.code} />{t.label}{t.locked ? <span className="badge" style={{ marginLeft: 8 }}>Always on</span> : null}<br /><span className="small muted">{t.help}</span></th>
              {(['email', 'push', 'text'] as const).map((ch) => <td key={ch}><label className="tick"><input type="checkbox" name={`${t.code}_${ch}`} defaultChecked={t[ch]} disabled={t.locked} aria-label={`${t.label} by ${ch === 'push' ? 'phone alert' : ch}`} /></label></td>)}
            </tr>))}</tbody></table></div>
        {v.has_phone ? null : <p className="small muted">Texts need a mobile number on <Link href="/account/profile">your profile</Link>.</p>}
        {v.has_app ? null : <p className="small muted">Phone alerts come from the Ajar app once you allow alerts in it.</p>}
        <fieldset className="stack"><legend>How often</legend>
          {[['instant', 'At once', 'Each notice as it happens.'], ['daily', 'One email a day', 'A morning summary of what can wait.'], ['weekly', 'One email a week', 'A Monday summary of what can wait.']].map(([k, w, h]) => (
            <label key={k} className="check"><input type="radio" name="frequency" value={k} defaultChecked={v.frequency === k} /> <span><strong>{w}</strong>: {h}</span></label>))}</fieldset>
        <fieldset className="stack"><legend>Quiet hours</legend>
          <label className="check"><input type="checkbox" role="switch" className="switch" name="quiet_on" defaultChecked={v.quiet_on} /> <span>Hold emails and phone alerts during these hours (Toronto time). Texts are not sent late.</span></label>
          <div className="grid2"><label className="field"><span>From</span><input type="time" name="quiet_from" defaultValue={v.quiet_from} /></label><label className="field"><span>Until</span><input type="time" name="quiet_until" defaultValue={v.quiet_until} /></label></div></fieldset>
      </Form>
    </div>
  );
}
