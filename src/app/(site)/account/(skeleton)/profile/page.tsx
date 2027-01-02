import { stop } from '@almash/kit/time';
import Link from 'next/link';
import { AppleRelayNote } from '@almash/kit/forms/relay-note';
import { privateMeta } from '@/features/account/AuthShell';
import { Form } from '@/features/forms/Form';
import { saveProfile } from '@/server/actions/auth';
import { birthdaySet } from '@/server/actions/prefs';
import { requireAccount } from '@/server/account';
import { boot } from '@/server/site';
import { api } from '@/lib/db/repo';
import { when } from '@/lib/format';
import { accountDeletion } from '@/server/actions/push';
import { AppAlertsCard } from '@/features/push/AppAlertsCard';
import { AppUnlockCard } from '@/features/app-shell/AppUnlockCard';

export const metadata = privateMeta('My profile');
export default async function Profile() {
  const [a, b] = await Promise.all([requireAccount('/account/profile'), boot()]);
  const del = await api<{ requested_at: string | null; open_rentals: number }>('account_deletion_state', { account_id: a.id });
  return (
    <div className="wrap narrow acct-page">
      <h1>My profile</h1>
      <div className="card">
        <Form action={saveProfile} submit="Save" busyText="Saving" testId="profile">
          <label className="field"><span>Name</span><input type="text" name="name" defaultValue={a.name} maxLength={80} required autoComplete="name" /><small>The other side sees your first name only.</small></label>
          <label className="field"><span>Email</span><input id="pf-email" type="email" value={a.email} readOnly disabled /><small>{a.verified ? 'Confirmed.' : 'Not confirmed yet.'} <Link href="/account/emails">Change it, or join two accounts</Link></small></label><AppleRelayNote inputId="pf-email" />
          <label className="field"><span>Mobile number</span><input type="tel" name="phone" defaultValue={a.phone ?? ''} autoComplete="tel" /><small>Only our team sees it.</small></label>
          <label className="field"><span>My area</span><select name="place_id" defaultValue={a.place_id ?? ''}><option value="">Choose an area</option>{b.places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label className="field"><span>About me</span><textarea name="bio" defaultValue={a.bio ?? ''} maxLength={1000} /><small>Shown on your listings.</small></label>
          <label className="check"><input type="checkbox" role="switch" className="switch" name="marketing_email" defaultChecked={a.marketing_email} /><span>Email me Ajar news and offers</span></label>
        </Form>
      </div>
      <div className="card stack" data-testid="birthday"><h2 style={{ marginTop: 0 }}>Birthday credit</h2>
        <p className="small muted">Tell us the day (no year) and we add wallet credit on your birthday. It can be changed once a year.</p>
        <Form action={birthdaySet} submit="Save my birthday" busyText="Saving" variant="ghost sm"><div className="grid2">
          <label className="field"><span>Month</span><select name="month" required defaultValue="">{['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].map((m, i) => <option key={m} value={i || ''}>{m || 'Choose'}</option>)}</select></label>
          <label className="field"><span>Day</span><input type="number" name="day" min={1} max={31} inputMode="numeric" required /></label></div></Form></div>
      <p><Link className="btn btn--ghost btn--sm ghost sm" href="/account/notifications">Notification choices</Link></p>
      <AppAlertsCard />
      <AppUnlockCard />
      <section className="card" aria-labelledby="del-h" data-testid="delete-account">
        <h2 id="del-h" style={{ marginTop: 0 }}>Delete my account</h2>
        {del.requested_at ? (
          <><p>You asked us to delete your account on {stop(when(del.requested_at))} We do it within 30 days and email you when it is done.</p>
            <Form action={accountDeletion} submit="Keep my account" variant="ghost sm" className=""><input type="hidden" name="do" value="withdraw" /></Form></>
        ) : (
          <><p className="small muted">Your profile, listings, messages and personal details are deleted within 30 days. Records we must keep by law (payments and tax) stay without your personal details.{del.open_rentals > 0 ? ' Your open rentals finish first.' : ''}</p>
            <Form action={accountDeletion} submit="Ask to delete my account" variant="danger sm" confirm="Ask us to delete your account and personal details?">
              <label className="field"><span>Anything we should know (optional)</span><textarea name="reason" maxLength={500} /></label>
            </Form></>
        )}
      </section>
    </div>
  );
}
