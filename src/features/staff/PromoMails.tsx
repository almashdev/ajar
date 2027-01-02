import { Do } from './ui';
import { day, plural } from '@/lib/format';
import { inDays, todayIso } from '@/lib/dates';

export interface PromoMail { id: string; subject: string; body: string; code: string | null; link: string; send_on: string; status: 'draft' | 'waiting' | 'approved' | 'sending' | 'sent' | 'stopped'; note: string | null; people: number | null; queued: number; author: string | null; approver: string | null; may_approve: boolean }
export interface PromoMails { people: number; address: boolean; day_cap: number; codes: string[]; rows: PromoMail[] }
export const mailState = (m: PromoMail): string => ({ draft: 'Draft', waiting: 'Waiting for approval', approved: `Approved by ${m.approver ?? 'an Admin'}, goes on ${day(m.send_on)}`, sending: `Going out: ${m.queued} of ${m.people ?? 0}`, sent: `Sent to ${plural(m.queued, 'person', 'people')}`, stopped: 'Stopped' })[m.status];
export const whoGets = (d: PromoMails): string => `${plural(d.people, 'person has', 'people have')} agreed to news and offers by email. Each gets it once and can stop with one click. Who texted STOP, owes money or has an open claim is left out.${d.people > d.day_cap ? ` Up to ${plural(d.day_cap, 'email')} go out a day, over three days at most.` : ''}`;
export const approveAsk = (m: PromoMail, people: number): string => `Send this to ${plural(people, 'person', 'people')} on ${day(m.send_on)}?`;
const Fields = ({ d, m }: { d: PromoMails; m?: PromoMail }) => (
  <>
    <label className="field"><span>Subject</span><input name="subject" required minLength={3} maxLength={120} defaultValue={m?.subject} /></label>
    <label className="field"><span>Message</span><textarea name="body" required minLength={20} maxLength={4000} rows={7} defaultValue={m?.body} /><small>An empty line starts a new paragraph. The greeting, the button and the unsubscribe link are added for you.</small></label>
    <div className="grid2">
      <label className="field"><span>Day</span><input type="date" name="send_on" required min={todayIso()} max={inDays(todayIso(), 365)} defaultValue={m?.send_on} /></label>
      <label className="field"><span>Promo code (optional)</span><select name="code" defaultValue={m?.code ?? ''}><option value="">None</option>{[...new Set([...(m?.code ? [m.code] : []), ...d.codes])].map((c) => <option key={c}>{c}</option>)}</select></label>
      <label className="field"><span>The button opens</span><input name="link" defaultValue={m?.link ?? '/rent'} pattern="\/[a-z0-9\/_\-]*" maxLength={190} /><small>A page of this site, for example /rent/camping.</small></label>
    </div>
  </>
);
/** One email to everybody who agreed (0290): written here, approved by a second person or an Admin, sent on its day. */
export function PromoMailDesk({ d }: { d: PromoMails }) {
  return (
    <>
      <p data-testid="mail-people">{whoGets(d)}</p>
      {d.address ? null : <p className="note bad">Nothing can be approved yet: an Admin first writes our mailing address in Settings.</p>}
      {d.rows.map((m) => (
        <section className="card stack" key={m.id} data-row={m.id} data-testid="promo-mail" data-state={m.status} style={{ marginBottom: 12 }}>
          <div><strong>{m.subject}</strong><br /><span className="small muted">{mailState(m)}. Day: {day(m.send_on)}. Written by {m.author ?? 'somebody who left'}.</span></div>
          {m.note ? <p className="note">{m.note}</p> : null}
          <blockquote className="small" style={{ whiteSpace: 'pre-line' }}>{m.body}</blockquote>
          <p className="small muted">{m.code ? `Promo code ${m.code}. ` : ''}The button opens {m.link}.</p>
          {m.status === 'draft' ? <Do name="promo_mail_do" values={{ do: 'ask', id: m.id }} label="Ask for approval" done="Asked. A colleague from Marketing or an Admin approves it." /> : null}
          {m.status === 'waiting' && !m.may_approve ? <p className="small muted">A colleague from Marketing or an Admin approves it.</p> : null}
          {m.may_approve ? <div className="grid2"><Do name="promo_mail_do" values={{ do: 'approve', id: m.id }} label={`Approve for ${plural(d.people, 'person', 'people')}`} confirm={approveAsk(m, d.people)} />
            <Do name="promo_mail_do" values={{ do: 'decline', id: m.id }} label="Send it back" variant="ghost sm" done="Sent back to the writer."><label className="field"><span>What to change</span><input name="note" required maxLength={300} /></label></Do></div> : null}
          {m.status === 'draft' || m.status === 'waiting' ? <details><summary>Change it</summary><Do name="promo_mail_do" values={{ do: 'save', id: m.id }} label="Save" done="Saved as a draft. Ask for approval again."><Fields d={d} m={m} /></Do></details> : null}
          {['draft', 'waiting', 'approved', 'sending'].includes(m.status) ? <Do name="promo_mail_do" values={{ do: 'stop', id: m.id }} label={m.status === 'draft' ? 'Throw it away' : 'Stop it'} variant="ghost sm" done="Stopped." confirm="Stop this email? Who has it already keeps it, and nobody else gets it." /> : null}
        </section>))}
      <h2>Write an email</h2>
      <Do name="promo_mail_do" values={{ do: 'save' }} label="Save the draft" done="Saved. Read it again, then ask for approval."><Fields d={d} /></Do>
    </>
  );
}
