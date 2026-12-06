import Link from 'next/link';
import { Form } from '@/features/forms/Form';
import { termsAck } from '@/server/actions/prefs';
import { staffDo } from '@/server/actions/staff';

// Two things every signed-in page can show. The terms notice: a pop-up with one button, logged when pressed. The data
// checks: what is missing or wrong on the account, each with the place to fix it; a blocking one stays until fixed, a
// warning sits quietly above the page.
export interface TermsNoticeData { id: number; title: string; summary: string; url: string }
export interface DataCheck { code: string; level: 'block' | 'warn'; title: string; body: string; fix_url: string; fix_label: string }

export function TermsNotice({ notice, staff = false }: { notice: TermsNoticeData | null; staff?: boolean }) {
  if (!notice) return null;
  return (
    <div className="pop-back" data-testid="terms-pop">
      <div className="pop" role="dialog" aria-modal="true" aria-labelledby="terms-pop-h">
        <h2 id="terms-pop-h">{notice.title}</h2>
        <p style={{ whiteSpace: 'pre-line' }}>{notice.summary}</p>
        <p><Link href={notice.url} target="_blank">Read the full text</Link></p>
        <Form action={staff ? staffDo : termsAck} submit="Got it" busyText="Saving" className="" testId="terms-ack">
          {staff ? <input type="hidden" name="_do" value="terms_ack" /> : null}<input type="hidden" name="id" value={notice.id} /></Form>
        <p className="small muted">Pressing the button records that you have seen this notice.</p>
      </div>
    </div>
  );
}

export function DataChecks({ checks, path }: { checks: DataCheck[]; path: string }) {
  // a check never covers the page that fixes it
  const open = checks.filter((c) => !path.startsWith(c.fix_url));
  if (!open.length) return null;
  return (
    <div className="wrap checks" role="region" aria-label="Things to fix on your account" data-testid="data-checks">
      {open.map((c) => (
        <div key={c.code} className={`note ${c.level === 'block' ? 'bad' : 'warn'} check-row`} role={c.level === 'block' ? 'alert' : 'status'}>
          <div><strong>{c.title}</strong>{c.level === 'block' ? <span className="badge bad" style={{ marginLeft: 8 }}>Needed</span> : null}<br /><span>{c.body}</span></div>
          <Link className="btn btn--primary btn--sm sm" href={c.fix_url}>{c.fix_label}</Link>
        </div>))}
    </div>
  );
}
