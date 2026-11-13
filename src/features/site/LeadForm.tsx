import { Form } from '@/features/forms/Form';
import { sendLead } from '@/server/actions/lead';

// The lead form (contact, lister interest). One muted consent line with the privacy link, a honeypot, Turnstile when
// its site key is set.
export function LeadForm({ form, path, cta = 'Send message', ask = 'How can we help?' }: { form: string; path: string; cta?: string; ask?: string }) {
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  return (
    <Form action={sendLead} submit={cta} testId={`lead-${form}`}>
      <input type="hidden" name="form" value={form} /><input type="hidden" name="path" value={path} />
      <div className="hp" aria-hidden="true"><label>Website<input type="text" name="website" tabIndex={-1} autoComplete="off" /></label></div>
      <div className="grid2">
        <label className="field"><span>Your name</span><input type="text" name="name" autoComplete="name" maxLength={80} required /></label>
        <label className="field"><span>Email</span><input type="email" name="email" autoComplete="email" /></label>
      </div>
      <label className="field"><span>Mobile number</span><input type="tel" name="phone" autoComplete="tel" /><small>Leave an email or a number, whichever you prefer.</small></label>
      <label className="field"><span>{ask}</span><textarea name="message" maxLength={2000} /></label>
      {siteKey ? <div className="cf-turnstile" data-sitekey={siteKey} /> : null}
      <p className="small muted">We use this to reply and to send Ajar news now and then. Unsubscribe with one click. See the <a href="/privacy">privacy policy</a>.</p>
    </Form>
  );
}
