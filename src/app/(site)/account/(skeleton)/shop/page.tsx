import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { requireAccount } from '@/server/account';
import { boot, media } from '@/server/site';
import { Form } from '@/features/forms/Form';
import { saveShop } from '@/server/actions/listing';
import { removeMyPhotos } from '@/server/actions/sourcing';
import { ShopImage } from '@/features/listing/ShopImage';

// The lister edits their shop page (YP-05): address, name, introduction, area, logo and banner.
export const metadata = privateMeta('My shop page');
export const dynamic = 'force-dynamic';
interface Mine { handle: string; name: string; bio: string; place_id: string | null; logo?: string | null; banner?: string | null; exists: boolean; live: boolean; approved: boolean; /** items of the shop show photos of its own website */ site_photos: boolean }
export default async function MyShop() {
  const a = await requireAccount('/account/shop');
  const [s, b] = await Promise.all([api<Mine>('shop_mine', { account_id: a.id }), boot()]);
  return (
    <div className="wrap narrow acct-page">
      <h1>My shop page</h1>
      <p className="muted">One page with your name, a short introduction, the area you rent from, every item you list and your reviews. It never shows your phone, email or address.</p>
      {!s.approved ? <p className="note">Your shop opens once your lister profile is approved.</p> : null}
      {s.exists && s.live ? <p className="note ok">Your shop is live at <Link href={`/shop/${s.handle}`}>ajar.rent/shop/{s.handle}</Link>.</p> : s.exists ? <p className="note">Your shop is saved. It goes live with your first live listing.</p> : null}
      <div className="card"><Form action={saveShop} submit={s.exists ? 'Save my shop' : 'Open my shop'} testId="shop-form">
        <label className="field"><span>Shop address</span><input type="text" name="handle" defaultValue={s.handle} required minLength={3} maxLength={40} pattern="[a-z0-9][a-z0-9\-]{2,39}" /><small>Lower-case letters, numbers and dashes: ajar.rent/shop/your-address</small></label>
        <label className="field"><span>Shop name</span><input type="text" name="name" defaultValue={s.name} required minLength={2} maxLength={80} /></label>
        <label className="field"><span>Introduction</span><textarea name="bio" defaultValue={s.bio} maxLength={1500} rows={5} /><small>What you rent, how you look after it, how pickup usually works. No phone numbers, emails or web addresses.</small></label>
        <label className="field"><span>Area you rent from</span><select name="place_id" defaultValue={s.place_id ?? ''}><option value="">Where most of my items are</option>{b.places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      </Form></div>
      {s.exists ? <div className="card stack" style={{ marginTop: 16 }}>
        <h2 style={{ marginTop: 0 }}>Logo and banner</h2>
        <div className="grid2"><div>{s.logo ? <img src={media(s.logo)} alt="Your logo" width={84} height={84} style={{ borderRadius: '50%', objectFit: 'cover' }} /> : <p className="small muted">No logo yet.</p>}<ShopImage kind="logo" /></div>
          <div>{s.banner ? <img src={media(s.banner)} alt="Your banner" className="shop-banner" width={600} height={150} /> : <p className="small muted">No banner yet.</p>}<ShopImage kind="banner" /></div></div>
      </div> : null}
      {s.site_photos ? <div className="card stack" style={{ marginTop: 16 }}>
        <h2 style={{ marginTop: 0 }}>Photos of your website</h2>
        <p>Items you have not published yet show the photos of your own website. Your own photos replace them as soon as a listing is live.</p>
        <Form action={removeMyPhotos} submit="Remove these photos" variant="ghost" testId="photos-off" confirm="Take the photos of your website off Ajar for good? Your listings keep their own photos." />
      </div> : null}
    </div>
  );
}
