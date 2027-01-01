import '@almash/kit/learn/learn.css';
import { AdminEmailRules, type EmailRuleRow } from '@almash/kit/src/ui/AdminEmailRules.tsx';
import { emailRuleSet } from '@/server/actions/heal';
import { asStaff } from '@/server/staff';
import { Do } from '@/features/staff/ui';

// Every number, switch and wording an Admin may change. Nothing here is a constant in code.
interface S { key: string; value: unknown; label: string; grp: string }
const GROUPS: Record<string, string> = { approval: 'Verification and approval', listing: 'Listings', requests: 'Rent requests', fees: 'Fees', leads: 'Leads', seo: 'Search engines', game: 'Prize game', email: 'Email', phone: 'Phone', brand: 'Brand', careers: 'Careers', content: 'Home page and content', documents: 'Documents to sign' };
export default async function Settings() {
  const [rows, emailRules] = await Promise.all([asStaff<S[]>('admin_read', 'settings'), asStaff<EmailRuleRow[]>('admin_read', 'email_rules')]);
  const groups = [...new Set(rows.map((r) => r.grp))].sort((a, b) => Object.keys(GROUPS).indexOf(a) - Object.keys(GROUPS).indexOf(b));
  return (
    <>
      <h1>Settings</h1>
      <AdminEmailRules rows={emailRules} set={emailRuleSet} />
      {groups.map((g) => (
        <section key={g}><h2>{GROUPS[g] ?? g.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())}</h2><div className="stack">
          {rows.filter((r) => r.grp === g).map((r) => (
            <div className="card" key={r.key} style={{ maxWidth: 640 }}>
              <Do name="setting_set" values={{ key: r.key }} label="Save" done="Saved.">
                {typeof r.value === 'boolean'
                  ? <label className="field"><span>{r.label}</span><select name="value_json" defaultValue={String(r.value)}><option value="true">On</option><option value="false">Off</option></select></label>
                  : typeof r.value === 'number'
                    ? <label className="field"><span>{r.label}</span><input type="number" inputMode="numeric" name="value_json" defaultValue={r.value} required /></label>
                    : typeof r.value === 'string'
                      ? <label className="field"><span>{r.label}</span><input type="text" name="value" defaultValue={r.value} /></label>
                      : <label className="field"><span>{r.label}</span><textarea name="value_json" defaultValue={JSON.stringify(r.value)} required /><small>Keep the same shape.</small></label>}
              </Do>
            </div>
          ))}
        </div></section>
      ))}
    </>
  );
}
