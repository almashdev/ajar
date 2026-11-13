import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { Form } from '@/features/forms/Form';
import { saveProfile } from '@/server/actions/auth';
import { requireAccount } from '@/server/account';
import { boot } from '@/server/site';

export const metadata = privateMeta('My profile');
export default async function Profile() {
  const [a, b] = await Promise.all([requireAccount('/account/profile'), boot()]);
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>My profile</h1>
      <div className="card">
        <Form action={saveProfile} submit="Save" busyText="Saving" testId="profile">
          <label className="field"><span>Name</span><input type="text" name="name" defaultValue={a.name} maxLength={80} required autoComplete="name" /><small>The other side sees your first name only.</small></label>
          <label className="field"><span>Email</span><input type="email" value={a.email} readOnly disabled /><small>{a.verified ? 'Confirmed.' : 'Not confirmed yet.'}</small></label>
          <label className="field"><span>Mobile number</span><input type="tel" name="phone" defaultValue={a.phone ?? ''} autoComplete="tel" /><small>Only our team sees it.</small></label>
          <label className="field"><span>My area</span><select name="place_id" defaultValue={a.place_id ?? ''}><option value="">Choose an area</option>{b.places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label className="field"><span>About me</span><textarea name="bio" defaultValue={a.bio ?? ''} maxLength={1000} /><small>Shown on your listings.</small></label>
          <label className="check"><input type="checkbox" name="marketing_email" defaultChecked={a.marketing_email} /><span>Email me Ajar news and offers</span></label>
        </Form>
      </div>
    </div>
  );
}
