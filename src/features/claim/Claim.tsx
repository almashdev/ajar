'use client';
import { ClaimLink, ClaimStart, ClaimStepForms } from '@almash/kit/claim/parts';
import { claimWords, type ClaimAnswer, type ClaimState, type ClaimView } from '@almash/kit/claim';
import { claimAgain, claimEnter, claimSave, claimStart } from '@/server/actions/claim';

// The kit's claim pages with Ajar's words and actions.
const W = claimWords('Ajar');
async function sendDoc(fd: FormData): Promise<ClaimAnswer> {
  const res = await fetch('/api/claim-doc', { method: 'POST', headers: { 'x-claim-key': String(fd.get('key') ?? '') }, body: fd.get('doc') as File });
  return (await res.json()) as ClaimAnswer;
}
export const Start = ({ slug, children }: { slug: string; children?: React.ReactNode }) => <ClaimStart slug={slug} start={claimStart} sendDoc={sendDoc} words={W}>{children}</ClaimStart>;
export const OpenLink = ({ token, view }: { token: string; view: ClaimView }) => <ClaimLink token={token} view={view} enter={claimEnter} again={claimAgain} words={W} />;
export const Steps = ({ state }: { state: ClaimState }) => <ClaimStepForms state={state} save={claimSave} words={W} />;
