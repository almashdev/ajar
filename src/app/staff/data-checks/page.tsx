import Link from 'next/link';
import { LISTER_STATE, sayState } from '@/features/staff/words';
import { readIssues, type DataIssue } from '@almash/kit/data-checks';
import { asStaff } from '@/server/staff';
import { AnswerForms, RemindForm } from '@/features/staff/DataChecks';
import { when } from '@/lib/format';

interface Row { id: string; name: string; lister_status: string; issues: DataIssue[]; reminded_at: string | null }

// Every open data check (REQ-029): listers and renting members whose account has something wrong, newest first.
export default async function DataChecksPage() {
  const d = await asStaff<{ accounts: Row[] }>('staff_read', 'data_checks', {});
  return (<>
    <h1>Data checks</h1>
    <p className="muted">Accounts of listers and renting members with something to fix: a missing detail, an ID that expired, a bank account in another name, a pickup address in another province. Put a warning off, mark it correct, or email the member what to fix. The 50 newest accounts show first; the next ones follow as these are settled.</p>
    {d.accounts.length === 0 ? <p className="muted">Every lister and renting member account is in order.</p> : <ul className="plain stack" data-testid="dc-accounts">{d.accounts.map((a) => (
      <li key={a.id} className="card stack">
        <p><Link href={`/staff/accounts/${a.id}`}><strong>{a.name}</strong></Link>{a.lister_status !== 'none' ? `, lister: ${sayState(LISTER_STATE, a.lister_status).toLowerCase()}` : ''}{a.reminded_at ? <span className="small muted"> · emailed {when(a.reminded_at)}</span> : null}</p>
        {readIssues(a.issues).map((i) => (<div key={i.key} className="stack">
          <p className="small"><span className={`badge ${i.severity === 'blocking' ? 'bad' : 'warn'}`}>{i.severity === 'blocking' ? 'Must fix' : 'Check'}</span> <strong>{i.label}.</strong> {i.message} <span className="muted">{i.fix}</span></p>
          <AnswerForms issue={i} id={a.id} /></div>))}
        <RemindForm id={a.id} />
      </li>))}</ul>}
  </>);
}
