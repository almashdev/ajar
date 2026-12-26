import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { gateAllows } from '@almash/kit/learn';
import '@almash/kit/bug-report/bug-report.css';
import { VoiceEnhancer } from '@almash/kit/dictation/enhancer';
import { requireStaff, asStaff } from '@/server/staff';
import { learn, LEARN } from '@/features/learn/server';
import { Shell, type Overview } from '@/features/staff/ui';
import { settle } from '@/lib/settle';
import { sortsOf } from '@/server/list-sorts';
import { TermsNotice, type TermsNoticeData } from '@/features/account/Notices';

const EMPTY: Overview = { requests_new: 0, requests_accepted: 0, listings_review: 0, listers_pending: 0, leads_new: 0, todos_open: 0, alerts_unread: 0, listings_live: 0, accounts_7d: 0, visitors_24h: 0, owner_steps_open: 0 };
export const metadata = { title: 'Ajar staff', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';
export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  // the academy gate (off unless an Admin turns it on): until their path is passed, only the academy and the guide open
  const path = (await headers()).get('x-path') ?? '/staff', staff = await requireStaff(path);
  if (!gateAllows(path, LEARN) && (await learn.gate(staff.id).catch(() => null))?.blocked) redirect(LEARN.academy);
  // the menu counts never take the portal down (release 46 port: per-section fallbacks)
  const [o, sorts, t] = await Promise.all([settle(asStaff<Overview>('staff_read', 'overview'), EMPTY, 'menu counts'), sortsOf(staff.id),
    // "We've updated our terms": each staff member confirms once, in one click (logged)
    settle(asStaff<{ notice: TermsNoticeData | null }>('staff_read', 'terms_pending'), { notice: null }, 'terms notice')]);
  return <Shell staff={staff} o={o} sorts={sorts}>{children}<TermsNotice notice={t.notice} staff /><VoiceEnhancer buttonClass="btn ghost sm" /></Shell>;
}
