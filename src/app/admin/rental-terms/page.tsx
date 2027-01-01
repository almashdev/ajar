import { prepareContent } from '@almash/kit/src/esign/content.ts';
import { esign } from '@/integrations/esign';
import { requireAdmin } from '@/server/staff';
import { when } from '@/lib/format';

// The rental terms every renter signs with a rental (YP-15): Ajar's fixed clauses, then the lister's own terms under
// their own heading. A change to the text is a new version in a migration, so a signed rental never changes.
const SAMPLE = { number: 'AJ-10001', item: 'Cordless drill with two batteries', renter_name: 'The renter', lister_first: 'The lister', when: 'Saturday, May 2, 2026 to Sunday, May 3, 2026', total: '$48.40 CAD',
  deposit: '$50.00 CAD', cancel_hours: '48', late_refund: '50', lister_terms: 'The lister\'s own terms appear here, as they were when the renter signed.',
  // on Ajar; on a lister's own store these four read as the store's booking site (never Ajar)
  platform: 'Ajar', platform_team: 'Ajar\'s team', platform_terms: 'the Ajar terms of use',
  platform_role: 'Ajar is the marketplace: it provides the website, the payments and these terms, and it is not a party to the rental. Ajar does not own, store, inspect, deliver or insure the item.' };
export default async function RentalTerms() {
  await requireAdmin('/admin/rental-terms');
  const a = await (await esign()).rpc<{ title: string; version: number; body: string; published_at?: string } | null>('agreement_current', { p_kind: 'rental_terms' });
  const c = a ? await prepareContent(a, SAMPLE) : null;
  return (
    <>
      <h1>Rental terms</h1>
      <p className="muted">What every renter signs on the pay page, with sample values. The cancellation hours and refund percent come from Settings. The renter and the lister each get the signed PDF with its certificate.</p>
      {a && c ? <div className="card stack terms-doc" style={{ maxWidth: 760 }}><p className="small muted">Version {a.version}{a.published_at ? `, in use since ${when(a.published_at)}` : ''}</p>
        {c.blocks.map((b, i) => b.t === 'title' ? <h2 key={i} style={{ marginTop: 0 }}>{b.text}</h2> : b.t === 'h' ? <h3 key={i} style={{ marginTop: 20 }}>{b.text}</h3> : <p key={i}>{b.t === 'li' ? '• ' : ''}{b.text}</p>)}</div>
        : <p className="note bad">No rental terms are published. The database migrations put them in place; check Site health.</p>}
      <p className="small muted">A lawyer&rsquo;s review is recommended before launch. To change the text, ask for a new version: signed rentals keep the version they signed.</p>
    </>
  );
}
