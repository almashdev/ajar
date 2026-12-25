import { Form } from '@/features/forms/Form';
import { AppleRelayNote } from '@almash/kit/forms/relay-note';
import { sendLead } from '@/server/actions/lead';
import { Turnstile } from '@/features/forms/Turnstile';

// The lead form (contact, lister interest). One muted consent line with the privacy link, a honeypot, Turnstile when
// its site key is set.
export function LeadForm({ form, path, cta = 'Send message', ask = 'How can we help?', keep = `lead-${form}`, follow = true }: { form: string; path: string; cta?: string; ask?: string; /** the name its draft is kept under in this browser */ keep?: string; /** false: a form that was not sent stays in this browser and never becomes a lead */ follow?: boolean }) {
  return (
    <Form action={sendLead} submit={cta} testId={`lead-${form}`} keep={keep} capture={follow ? form : undefined}>
      <input type="hidden" name="form" value={form} /><input type="hidden" name="path" value={path} />
      <div className="hp" aria-hidden="true"><label>Website<input type="text" name="website" tabIndex={-1} autoComplete="off" /></label></div>
      <div className="grid2">
        <label className="field"><span>Your name</span><input type="text" name="name" autoComplete="name" maxLength={80} required /></label>
        <label className="field"><span>Email</span><input id="lead-email" type="email" name="email" autoComplete="email" /></label><AppleRelayNote inputId="lead-email" />
      </div>
      <label className="field"><span>Mobile number</span><input type="tel" name="phone" autoComplete="tel" /><small>Leave an email or a number, whichever you prefer.</small></label>
      <label className="field"><span>{ask}</span><textarea name="message" maxLength={2000} /></label>
      <Turnstile />
      <p className="small muted">We use this to reply and to send Ajar news now and then.{follow ? ' If you stop before you send it, we keep the contact you typed so we can help.' : ''} Unsubscribe with one click. See the <a href="/privacy">privacy policy</a>.</p>
    </Form>
  );
}
