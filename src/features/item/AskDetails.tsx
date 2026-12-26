'use client';
import Link from 'next/link';
import { useState } from 'react';
import { HEARD, TIMES } from './words';

/** When in the day, pickup or delivery, how many: asked with the dates (REQ-051, REQ-052). */
export function AskWhen() {
  const [how, setHow] = useState<'pickup' | 'delivery'>('pickup');
  return (
    <>
      <div className="grid2">
        <label className="field"><span>Pickup time</span><select name="time_from" defaultValue="10:00">{TIMES.map(([v, w]) => <option key={v} value={v}>{w}</option>)}</select></label>
        <label className="field"><span>Return time</span><select name="time_to" defaultValue="17:00">{TIMES.map(([v, w]) => <option key={v} value={v}>{w}</option>)}</select></label>
      </div>
      <fieldset className="stack"><legend>How do you want it?</legend>
        <label className="check"><input type="radio" name="handover" value="pickup" checked={how === 'pickup'} onChange={() => setHow('pickup')} /> <span>I will pick it up</span></label>
        <label className="check"><input type="radio" name="handover" value="delivery" checked={how === 'delivery'} onChange={() => setHow('delivery')} /> <span>Deliver it to me, if it can be</span></label>
        {how === 'delivery' ? <label className="field"><span>Delivery address</span><input name="address" required minLength={5} maxLength={300} autoComplete="street-address" /></label> : null}
      </fieldset>
      <label className="field"><span>How many</span><input type="number" inputMode="numeric" name="quantity" min={1} max={500} defaultValue={1} required /></label>
    </>
  );
}
/** The renter's details: who, and how to reach them. */
export function AskDetails({ me }: { me: { email: string; name: string; phone: string | null } | null }) {
  return (
    <>
      {me ? null : <>
        <div className="grid2">
          <label className="field"><span>First name</span><input name="first" autoComplete="given-name" maxLength={40} required /></label>
          <label className="field"><span>Last name</span><input name="last" autoComplete="family-name" maxLength={40} required /></label>
        </div>
        <label className="field"><span>Email</span><input type="email" name="email" autoComplete="email" maxLength={200} required /></label>
      </>}
      <label className="field"><span>Phone</span><input type="tel" name="phone" autoComplete="tel" maxLength={24} required defaultValue={me?.phone ?? ''} /></label>
      <label className="field"><span>Note (optional)</span><textarea name="message" maxLength={2000} rows={2} placeholder="Size, what it is for" /></label>
      <label className="field"><span>How did you hear about us? (optional)</span><select name="heard" defaultValue=""><option value="">Choose</option>{HEARD.map(([v, w]) => <option key={v} value={v}>{w}</option>)}</select></label>
      {me ? null : <label className="check"><input type="checkbox" name="marketing" value="1" /> <span>Send me offers by email</span></label>}
      <label className="check"><input type="checkbox" name="agree" value="1" required /> <span>I agree to the <Link href="/terms">terms</Link> and <Link href="/privacy">privacy policy</Link></span></label>
    </>
  );
}
