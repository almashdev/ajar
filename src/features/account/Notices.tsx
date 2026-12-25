import Link from 'next/link';
import { Form } from '@/features/forms/Form';
import { termsAck } from '@/server/actions/prefs';
import { staffDo } from '@/server/actions/staff';
import type { DataCheck } from './now';

// The terms notice every signed-in page can show (a pop-up with one button, logged when pressed), and the account's data
// checks in full for the account home (CheckLine is the one line other pages show).
export interface TermsNoticeData { id: number; title: string; summary: string; url: string }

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

/** The open checks in full, on the account home: what is missing, why, and the place to fix it. */
export function DataChecks({ checks }: { checks: DataCheck[] }) {
  return (
    <ul className="now" id="to-fix" aria-label="Things to finish on your account" data-testid="data-checks">
      {checks.map((c) => (
        <li key={c.code} className={c.level === 'block' ? 'need' : undefined}>
          <span><b>{c.title}{c.level === 'block' ? <> <span className="badge bad">Needed</span></> : null}</b><small>{c.body}</small></span>
          <Link className="btn btn--ghost btn--sm ghost sm" href={c.fix_url}>{c.fix_label}</Link>
        </li>))}
    </ul>
  );
}
