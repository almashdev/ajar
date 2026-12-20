import '@almash/kit/social/social.css';
import { SocialPlanView, SOCIAL_INTRO, monthName, type SocialFormProps, type SocialPlan } from '@almash/kit/social';
import { asStaff, requireStaff } from '@/server/staff';
import { Do } from '@/features/staff/ui';
import { appUrl } from '@/lib/env';

// The social content plan (almash REQ-008), built once in the kit (REQ-078, kit social): next month's posts are written
// for each channel on the 20th and wait here. Marketing (or an Admin) reads, edits, writes again and approves; a post is
// marked as posted only after approval, with its link.
const DONE: Record<string, string> = { save: 'Saved as a draft: approve it again.', regenerate: 'Written again. Read it, then approve it.', approve: 'Approved.', approve_all: 'Approved.', reject: 'Set aside.', posted: 'Marked as posted.' };
function Form({ label, hidden, quiet, children }: SocialFormProps) {
  return <Do name="social_decide" values={hidden} label={label} variant={quiet ? 'ghost sm' : undefined} done={DONE[hidden.do]}
    confirm={hidden.do === 'approve_all' ? `${label} as written?` : undefined}>{children}</Do>;
}

export default async function SocialPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const st = await requireStaff('/staff/social');
  const sp = await searchParams;
  if (st.role !== 'admin' && st.role !== 'marketing') return <><h1>Social plan</h1><p className="muted">The social plan is kept by Marketing and Admins.</p></>;
  const v = await asStaff<SocialPlan>('staff_read', 'social', /^\d{4}-\d{2}-\d{2}$/.test(sp.month ?? '') ? { month: sp.month } : {});
  return (<>
    <h1>Social plan: {monthName(v.month)}</h1>
    <p className="muted">{SOCIAL_INTRO}</p>
    <SocialPlanView plan={v} origin={appUrl()} monthHref={(m) => `/staff/social?month=${m}`} Form={Form} />
  </>);
}
