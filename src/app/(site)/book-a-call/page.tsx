import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { AppleRelayNote } from '@almash/kit/forms/relay-note';
import { SITE } from '@/lib/site-seo';
import { api } from '@/lib/db/repo';
import { Page } from '@/features/site/Page';
import { Form } from '@/features/forms/Form';
import { Turnstile } from '@/features/forms/Turnstile';
import { CALL_TOPICS } from '@/features/leads/names';
import { slotDays, type CallSlots } from '@/features/leads/call-slots';
import { bookCall } from '@/server/actions/call-booking';

// A call with our team at a time the person chooses (0292). Off until an Admin switches it on; then the contact page links here.
export const dynamic = 'force-dynamic';
export const generateMetadata = () => pageMeta(SITE, { title: 'Book a call with the Ajar team', description: 'Choose a day and a time, and a person on the Ajar team calls you about renting, listing your items or your account.', path: '/book-a-call', noindex: true });
export default async function BookCall() {
  const s = await api<CallSlots>('meeting_slots'), days = slotDays(s.slots);
  return (
    <Page title="Book a call" path="/book-a-call" lead={days.length ? `Choose a time and we call you. It takes about ${s.minutes} minutes.` : undefined}>
      {days.length ? <div className="card"><Form action={bookCall} submit="Book the call" testId="book-call" keep="book-call">
        <div className="hp" aria-hidden="true"><label>Website<input type="text" name="website" tabIndex={-1} autoComplete="off" /></label></div>
        <label className="field"><span>Time (Toronto)</span><select name="at" required defaultValue=""><option value="" disabled>Choose a time</option>{days.map((d) => <optgroup key={d.day} label={d.day}>{d.times.map((t) => <option key={t.at} value={t.at}>{d.day}, {t.label}</option>)}</optgroup>)}</select></label>
        <div className="grid2">
          <label className="field"><span>Your name</span><input type="text" name="name" autoComplete="name" maxLength={80} required /></label>
          <label className="field"><span>Phone number we call</span><input type="tel" name="phone" autoComplete="tel" required /></label>
          <label className="field"><span>Email</span><input id="call-email" type="email" name="email" autoComplete="email" required /></label><AppleRelayNote inputId="call-email" />
          <label className="field"><span>What is it about?</span><select name="topic" defaultValue="renting">{Object.entries(CALL_TOPICS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        </div>
        <label className="field"><span>Anything we should know first? (optional)</span><textarea name="note" maxLength={1000} rows={3} /></label>
        <Turnstile />
        <p className="small muted">We use this for the call only, and send one email with the time and a link to cancel. See the <a href="/privacy">privacy policy</a>.</p>
      </Form></div> : <p>No times are open now. <a href="/contact">Write to us</a> and leave your number: a person calls you.</p>}
    </Page>
  );
}
