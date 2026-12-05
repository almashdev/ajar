// The Admin's email rules (kit 0.2.0; sql/admin-email-quiet.sql.tmpl): for each staff email kind, at once, in the daily
// email (07:00 Toronto) or off, for this Admin. Locked kinds (security, legal, pay, receipts) always go at once. A server
// component with one plain form per kind; the business passes the rows (app.admin_email_rules_read) and a server action
// that calls app.admin_email_rule_set with the signed-in Admin's id. Styled by @almash/kit/learn/learn.css (lr-*).
type Action = (f: FormData) => void | Promise<void>;
export interface EmailRuleRow { template: string; label: string | null; default: 'now' | 'digest' | 'off'; mine: 'now' | 'digest' | 'off' | null; locked: boolean }
const WORD = { now: 'At once', digest: 'Daily email', off: 'Off' } as const;
const name = (r: EmailRuleRow) => r.label ?? r.template.replace(/^staff_/, '').replace(/_/g, ' ');

export function AdminEmailRules({ rows, set }: { rows: readonly EmailRuleRow[]; set: Action }) {
  return (
    <section className="lr-card" aria-labelledby="email-rules" data-guide="admin-email-rules">
      <h2 className="lr-h2" id="email-rules">Emails to you</h2>
      <p className="lr-small lr-muted">Staff emails to an Admin come in one daily email at 07:00, except those you choose to get at once (at most 3 an hour; more wait for the daily email). Security codes, legal notices, pay and receipts always come at once. Everything still shows in the bell.</p>
      {rows.length === 0 ? <p className="lr-muted">No staff emails yet.</p> : (
        <ul className="lr-list">{rows.map((r) => (
          <li key={r.template} className="lr-row">
            <span>{name(r)}</span>
            {r.locked ? <span className="lr-small lr-muted">Always at once</span> : (
              <form action={set} className="lr-form">
                <input type="hidden" name="template" value={r.template} />
                <label><span className="lr-small">How it comes</span> <select name="mode" defaultValue={r.mine ?? ''}>
                  <option value="">Default ({WORD[r.default]})</option>
                  <option value="now">{WORD.now}</option><option value="digest">{WORD.digest}</option><option value="off">{WORD.off}</option>
                </select></label>
                <button type="submit" className="lr-btn lr-ghost">Save</button>
              </form>
            )}
          </li>
        ))}</ul>
      )}
    </section>
  );
}
