import Link from 'next/link';
import { stop } from '@almash/kit/time';
import { prepareContent } from '@almash/kit/src/esign/content.ts';
import { Do, Table } from '@/features/staff/ui';
import { TermsText } from '@/features/people/TermsText';
import { TERMS_STATE, type AdminTerms } from '@/features/people/words';
import { plural, when } from '@/lib/format';
import { asStaff, requireAdmin } from '@/server/staff';

// The program terms every lister signs (0291): the text in use, a new version, and who signed which. Nobody is asked until the setting
// is on, and a lawyer reads the text first.
export const dynamic = 'force-dynamic';
export default async function ProgramTermsAdmin() {
  await requireAdmin('/admin/lister-terms');
  const d = await asStaff<AdminTerms>('admin_read', 'program_terms'), c = await prepareContent(d.current, d.fields);
  return (
    <>
      <h1>Program terms</h1>
      <p className="muted">What a lister signs to rent out on Ajar: their duties, how either side ends it, and how the terms change. A new version is signed again by everybody.</p>
      {d.on ? <p>Approved listers are asked to sign. Reminders are {d.reminders ? 'on' : 'off'}.</p> : <p className="note" data-testid="terms-off">Nobody is asked to sign yet. This text is a draft: let a lawyer read it, publish their version below, then turn on &ldquo;Ask listers to sign the program terms&rdquo; in <Link href="/admin/settings">Settings</Link>, under Documents to sign.</p>}
      <dl className="kv" data-testid="terms-counts"><dt>Signed</dt><dd>{d.counts.signed}</dd><dt>Signed an earlier version</dt><dd>{d.counts.again}</dd><dt>Not signed</dt><dd>{d.counts.never}</dd></dl>
      <h2>In use: version {d.current.version}</h2><p className="small muted">Since {stop(when(d.current.published_at))} The days come from Settings.</p>
      <details><summary>Read it</summary><TermsText blocks={c.blocks} /></details>
      <details className="act"><summary className="btn btn--ghost btn--sm ghost sm">Publish a new version</summary><div className="card"><Do name="program_terms_publish" label="Publish" done="Published. Listers who signed before are asked to sign again once asking is on." confirm="Publish this text as the new version? Every lister has to sign it again.">
        <label className="field"><span>The whole text</span><textarea name="body" rows={24} defaultValue={d.current.body} required maxLength={40000} /><small># starts the title, ## a heading, - a point. {'{{lister_name}}, {{exit_days}} and {{change_days}}'} are filled in for each lister.</small></label></Do></div></details>
      <h2>Versions</h2>
      <Table label="Versions" head={['Version', 'Published', 'By', 'Signed by']} rows={d.versions.map((v) => [String(v.version), when(v.published_at), v.by ?? 'With a release', plural(v.signed, 'lister')])} />
      <h2>Listers</h2>
      <Table label="Listers" head={['Lister', 'State', 'Version', 'When', 'Copy']} empty="No approved lister yet." rows={d.listers.map((l) => [<Link key="l" href={`/staff/accounts/${l.id}`}>{l.name}</Link>, TERMS_STATE[l.state], l.version ? String(l.version) : '', when(l.signed_at), l.document_id ? <a key="d" href={`/account/documents/${l.document_id}`}>Download</a> : ''])} />
    </>
  );
}
