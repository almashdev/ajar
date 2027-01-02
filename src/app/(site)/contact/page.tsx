import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { Page } from '@/features/site/Page';
import { LeadForm } from '@/features/site/LeadForm';
import { boot, setting } from '@/server/site';

export const generateMetadata = () => pageMeta(SITE, { title: 'Contact the Ajar team', description: 'Send the Ajar team a message about a rental, a listing or your account. A person replies, usually the same day.', path: '/contact' });
export default async function Contact() {
  const b = await boot();
  const line = setting(b, 'shared_line_e164', '');
  return (
    <Page title="Contact the team" path="/contact" lead="A person on our team reads every message.">
      {line ? <p className="row"><a className="btn btn--primary" href={`tel:${line}`}>Call us</a><a className="btn btn--ghost ghost" href={`sms:${line}`}>Text us</a></p> : null}
      {setting(b, 'meetings_on', false) ? <p className="row"><Link className="btn btn--ghost ghost" href="/book-a-call">Choose a time for a call</Link></p> : null}
      <div className="card"><LeadForm form="contact" path="/contact" /></div>
      <p className="small muted" style={{ marginTop: 14 }}>About a live rental, a pickup or a return? Say so in your message and it goes to our Trust and Safety team first.</p>
    </Page>
  );
}
