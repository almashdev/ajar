import { AppleRelayNote } from '@almash/kit/forms/relay-note';
import Link from 'next/link';
import { Form } from '@/features/forms/Form';
import { Turnstile } from '@/features/forms/Turnstile';
import { DateFields } from '@/features/forms/DateFields';
import { todayIso } from '@/lib/dates';
import { wantedCreate } from '@/server/actions/wanted';
import { currentAccount } from '@/server/account';
import { allTowns, countIn, townGroups } from '@/features/shops/match';
import { readShops } from '@/server/shops';
import type { Boot } from '@/server/site';

// "Tell us what you need": the next step on every empty result and on every item page. The request is a quote request of
// another kind (app.quote_request, kind wanted); the renter hears by email when a matching listing goes live.
export interface WantedStart { title?: string; category?: string; place?: string; item?: string }
export async function WantedForm({ boot, start = {}, open = true }: { boot: Boot; start?: WantedStart; /** false: folded behind its heading */ open?: boolean }) {
  const [a, sr] = await Promise.all([currentAccount().catch(() => null), readShops()]);
  // every town of Canada that Ajar knows, by province: also the ones that have rental shops and no members yet
  const towns = townGroups(allTowns(sr, boot.places).filter((t) => !t.shopsOnly || countIn(sr, t.id)));
  const body = (
    <>
      <p>We email you when a match is listed near you, and show your request to people who may have one. They never see your name or email.</p>
      <Form action={wantedCreate} submit="Tell me when one is listed" testId="wanted-form" signal="wanted" capture="wanted" started={!!a}>
        <div className="hp" aria-hidden="true"><label>Website<input type="text" name="website" tabIndex={-1} autoComplete="off" /></label></div>
        {start.item ? <input type="hidden" name="item_slug" value={start.item} /> : null}
        {start.category ? <input type="hidden" name="category_id" value={start.category} /> : null}
        <div className="grid2">
          <label className="field"><span>What do you need?</span><input type="text" name="title" minLength={2} maxLength={90} required defaultValue={start.title ?? ''} placeholder="Party tent" /></label>
          <label className="field"><span>Where?</span><select name="place_id" defaultValue={start.place ?? ''}><option value="">Anywhere</option>{towns.map((g) => <optgroup key={g.region} label={g.region}>{g.towns.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>)}</select></label>
        </div>
        <DateFields min={todayIso()} />
        <div className="grid2">
          <label className="field"><span>Most you want to pay a day (optional)</span><input type="text" name="budget" inputMode="decimal" maxLength={10} placeholder="40" /></label>
          {a ? null : <label className="field"><span>Your email</span><input id="wanted-email" type="email" name="email" autoComplete="email" maxLength={200} required /></label>}
        </div>
        {a ? null : <AppleRelayNote inputId="wanted-email" />}
        {a ? null : <Turnstile />}
        <p className="small muted">{a ? 'We write to the email of your account.' : 'We use your email for this request only, also when you stop before you send it.'} Every email has a link that stops it. See the <Link href="/privacy">privacy policy</Link>.</p>
      </Form>
    </>
  );
  // the phone app reads this page and draws the form itself, from these values
  const spot = { 'data-form': 'wanted', 'data-start': JSON.stringify(start) };
  return open ? <section {...spot} className="card wanted" aria-labelledby="wanted-h"><h2 id="wanted-h">Tell us what you need</h2>{body}</section>
    : <details {...spot} className="card wanted"><summary><h2 id="wanted-h">Not here? Tell us what you need</h2></summary>{body}</details>;
}
