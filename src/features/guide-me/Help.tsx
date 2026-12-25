'use client';
import '@almash/kit/bug-report/bug-report.css';
import '@almash/kit/guide-me/guide-me.css';
import { BugReportButton } from '@almash/kit/bug-report/button';
import { GuideMe } from '@almash/kit/src/guide-me/GuideMe.tsx';
import { queueOf } from '@/features/uploads/queue';
import { FLOWS } from './flows';

// The staff header's help (0082, as the Almash site has it): Guide me and Report a bug (the button is also copied above any
// open pop-up, and is a left-edge tab on a phone: kit bug-report.css under 48rem). The member's Guide me in the account.
const BASES = [''];
export function StaffHelp({ role }: { role: string }) {
  return (
    <span className="row" style={{ gap: 6 }}>
      <GuideMe flows={FLOWS} portal="staff" admin={role === 'admin'} functions={[role]} bases={BASES} buttonClass="btn ghost sm" quietClass="btn ghost sm" />
      <BugReportButton uploads={queueOf('staff')} portal="staff" mineHref="/staff/bug-reports" buttonClass="btn ghost sm" primaryClass="btn" />
    </span>
  );
}
export function MemberGuide() {
  return <GuideMe flows={FLOWS} portal="account" people="member" bases={BASES} endpoint="/api/guide-me?as=member" buttonClass="btn ghost sm" quietClass="btn ghost sm" />;
}
