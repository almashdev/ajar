import { DateField } from '@almash/kit/ui/date-field';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { day, endSentence } from '@/lib/format';
import { requireAccount } from '@/server/account';
import { IdPhoto, PhotoForm } from '@/features/uploads/parts';

// ID checks: renters verify once before paying a rental. The images are kept for a set number of days after the
// check and then deleted for good; listers never see them.
export const metadata = privateMeta('My ID');
interface S { on: boolean; ok: boolean; selfie: boolean; retention_days: number; /** a rental ends after the ID runs out */ short: { rental_ends: string; id: string } | null; rental_id: string | null;
  current: { id: string; status: 'draft' | 'pending' | 'approved' | 'rejected'; front: boolean; selfie: boolean; submitted_at: string | null; reviewed_at: string | null; reason: string | null; /** the photo that was good and stays */ keeps: 'front' | 'selfie' | null; doc_kind: string | null; expires_on: string | null; valid_until: string | null; removed_on: string | null; remove_on: string | null } | null }
export default async function MyId() {
  const a = await requireAccount('/account/id');
  const s = await api<S>('id_mine', { account_id: a.id });
  const c = s.current;
  const open = !c || c.status === 'draft' || c.status === 'rejected' || (c.status === 'approved' && (!s.ok || !!s.short));
  // only what was wrong is asked for again
  const saved = (side: 'front' | 'selfie') => (c?.status === 'draft' && c[side]) || (c?.status === 'rejected' && c.keeps === side);
  const kept = c?.keeps || c?.status === 'draft' ? c : null;
  return (
    <div className="wrap narrow acct-page">
      <h1>My ID</h1>
      <p>Renters verify their ID once before paying a rental, so listers know who has their things. Our team checks it; the lister never sees it. We keep the images {s.retention_days} days after the check, then delete them for good.</p>
      {c?.status === 'approved' && s.ok ? <p className="note ok" data-testid="id-state">Your ID is verified until {day(c.valid_until)}.{c.removed_on ? ` The images were removed on ${day(c.removed_on)}.` : c.remove_on ? ` The images are removed on ${day(c.remove_on)}.` : ''}</p> : null}
      {s.ok && s.rental_id && !s.short && c?.status === 'approved' ? <p><a className="btn btn--primary" href={`/account/requests/${s.rental_id}`}>Go on with my rental</a></p> : null}
      {s.short && c?.status !== 'pending' ? <p className="note bad" data-testid="id-short">Your rental ends on {day(s.short.rental_ends)}, and your ID runs out before that. Add an ID that is valid until then.</p> : null}
      {c?.status === 'pending' ? <p className="note" data-testid="id-state">Your ID is being checked, sent {day(c.submitted_at)}. We email you when it is done, usually within a few hours.</p> : null}
      {c?.status === 'rejected' ? <p className="note bad" data-testid="id-state">{endSentence(c.reason ?? 'We could not verify your ID')} {c.keeps ? `Your ${c.keeps === 'front' ? 'photo of the ID' : 'selfie'} was fine, so we need only the other picture.` : 'Add it again below.'}{c.removed_on ? ` Its images were removed on ${day(c.removed_on)}.` : ''}</p> : null}
      {open ? <div className="card stack">
        <h2 className="h3">{c?.keeps ? 'One picture is left' : 'Add your ID'}</h2>
        <IdPhoto side="front" label="Photo of your ID (driver's licence, passport or ID card)" done={saved('front')} />
        {s.selfie ? <IdPhoto side="selfie" label="A selfie holding the same ID" done={saved('selfie')} /> : null}
        <PhotoForm what="id" group="id" label="Your ID" href="/account/id" keep={false} submit="Send for checking" testId="id-submit" className="stack"
          needs={[{ item: 'front', have: saved('front') ? 1 : 0, min: 1, words: 'Add a photo of your ID.' }, ...(s.selfie ? [{ item: 'selfie', have: saved('selfie') ? 1 : 0, min: 1, words: 'Add a selfie holding your ID.' }] : [])]}>
          <div className="row"><label className="field"><span>Kind of ID</span><select name="doc_kind" defaultValue={kept?.doc_kind ?? 'drivers_licence'}><option value="drivers_licence">Driver&rsquo;s licence</option><option value="passport">Passport</option><option value="id_card">ID card</option></select></label>
            <label className="field"><span>Expiry date (as on the ID)</span><DateField name="expires_on" defaultValue={kept?.expires_on ?? ''} /></label></div>
        </PhotoForm>
        <p className="small muted">Use a clear photo with all four corners. The selfie shows your face and the same ID.</p>
      </div> : null}
    </div>
  );
}
