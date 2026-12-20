import '@almash/kit/data-checks/data-checks.css';
import { readIssues, type DataIssue } from '@almash/kit/data-checks';
import { DataCheckPopup } from '@almash/kit/data-checks/popup';
import { Do } from '@/features/staff/ui';

// Data checks (REQ-029, kit data-checks): what is wrong on a member's account, with the fix. Staff put a warning off
// or mark it correct with the reason (a blocking one has to be fixed), and email the member what to fix.
export function AnswerForms({ issue, id }: { issue: DataIssue; id: string }) {
  if (issue.severity === 'blocking') return <p className="small"><strong>Must be fixed:</strong> it cannot be put off.</p>;
  return (<div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
    <Do name="data_check_answer" values={{ id, key: issue.key, answer: 'later' }} label="Remind me later" done="Put off for a day." />
    <Do name="data_check_answer" values={{ id, key: issue.key, answer: 'correct' }} label="It is correct" done="Marked correct. It comes back if the detail changes.">
      <label className="field"><span>Why it is correct</span><input type="text" name="reason" required minLength={5} maxLength={300} /></label></Do>
  </div>);
}
export function RemindForm({ id }: { id: string }) {
  return <Do name="data_check_remind" values={{ id }} label="Email the member what to fix" done="Sent. The member gets one email with each detail to fix." />;
}
export function StaffDataChecks({ issues, who, id }: { issues: unknown; who: string; id: string }) {
  const list = readIssues(issues);
  if (!list.length) return null;
  const answers = Object.fromEntries(list.map((i) => [i.key, <AnswerForms key={i.key} issue={i} id={id} />]));
  return <DataCheckPopup issues={list} who={who} answers={answers}><RemindForm id={id} /></DataCheckPopup>;
}
