import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { requireAccount } from '@/server/account';
import { boot } from '@/server/site';
import { ListerForm, type ListerField } from '@/features/account/ListerForm';

// Become a lister (YP-01): the fields are the ones an Admin chose, per lister type.
export const metadata = privateMeta('Become a lister');
export default async function BecomeALister() {
  const a = await requireAccount('/become-a-lister');
  const [form, b] = await Promise.all([api<{ fields: ListerField[]; approval: boolean }>('lister_form'), boot()]);
  return (
    <div className="wrap narrow" style={{ paddingTop: 28 }}>
      <h1>Become a lister</h1>
      <p className="muted">{a.lister_status === 'approved' ? 'Your lister profile is active. Change it any time.' : form.approval ? 'Tell us a little about you. Our team reviews new lister profiles, usually within a day.' : 'Tell us a little about you and start listing.'}</p>
      <div className="card"><ListerForm fields={form.fields} categories={b.categories.map((c) => [c.id, c.name])} current={{ type: a.lister_type ?? 'individual', answers: { ...a.lister_answers, phone: a.phone ?? '' } }} /></div>
    </div>
  );
}
