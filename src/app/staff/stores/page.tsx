import Link from 'next/link';
import { plainWords } from '@/features/staff/words';
import { asStaff, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { day } from '@/lib/format';

// Listers' own stores: where each one lives, its own domain and plan, and its rentals. Admin and Trust and Safety can
// close a store that breaks the rules; Admin grants a plan by hand with an end date.
interface S { account_id: string; handle: string; name: string; lister: string; email: string; origin: string; custom_domain: string | null; domain_status: string; rentals: number;
  plan: { status: string; period_end: string; cancel: boolean; granted: boolean } | null }
export default async function Stores() {
  const st = await requireStaff('/staff/stores');
  const rows = await asStaff<S[]>('staff_read', 'stores');
  const can = st.role === 'admin' || st.role === 'trust_safety';
  return (
    <>
      <h1>Stores</h1>
      <p className="muted">Listers&rsquo; own rental websites. A store shows only its owner&rsquo;s items and never names Ajar. Its own domain is served only when the DNS is verified and the plan is paid.</p>
      <Table label="Stores" empty="No store is open yet." head={['Store', 'Lister', 'Address', 'Own domain', 'Plan', 'Rentals', '']} rows={rows.map((s) => [s.name, <span key="l">{s.lister}<br /><span className="small muted">{s.email}</span></span>,
        <a key="o" href={s.origin} target="_blank" rel="noopener">{s.origin.replace('https://', '')}</a>, s.custom_domain ? `${s.custom_domain} (${plainWords(s.domain_status).toLowerCase()})` : '',
        s.plan ? `${s.plan.status === 'past_due' ? 'Payment failed' : s.plan.cancel ? 'Ends' : 'Renews'} ${day(s.plan.period_end)}${s.plan.granted ? ', given by Admin' : ''}` : 'Free', String(s.rentals),
        can ? <Do key="c" name="store_set" values={{ account_id: s.account_id, on: 'false' }} label="Close the store" variant="ghost sm" confirm="Close this store? Its pages stop at once." /> : null])} />
      {st.role === 'admin' ? <><h2>Give a plan by hand</h2>
        <Do name="plan_grant" label="Give the plan" done="Given."><div className="grid2">
          <label className="field"><span>Lister&rsquo;s email</span><input type="email" name="email" required /></label>
          <label className="field"><span>Plan</span><select name="product" defaultValue="store_domain"><option value="store_domain">Store on its own domain</option></select></label>
          <label className="field"><span>Until</span><input type="date" name="until" required /></label></div></Do></> : null}
      <p className="small"><Link href="/staff/sponsored">Sponsored listings</Link></p>
    </>
  );
}
