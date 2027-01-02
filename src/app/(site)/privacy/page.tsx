import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { Page } from '@/features/site/Page';
import { runBy } from '@/server/legal';

export const generateMetadata = () => pageMeta(SITE, { title: 'Ajar privacy policy', description: 'What Ajar collects, why, who sees it and your choices: account details, listings, messages, first-party visit data and marketing email.', path: '/privacy' });
export default async function Privacy() {
  const owner = await runBy();
  return (
    <Page title="Privacy policy" path="/privacy" lead="Last updated January 2, 2027.">
      <h2>What we collect</h2><p>Account details you give us (name, email, mobile number, pickup area), your listings and photos, rent requests and messages, and what you send through forms and the prize game.</p>
      <h2>Forms you do not send</h2><p>When you type your name, email or mobile number into a form and stop before you send it, we keep that contact, the name of the form and the page, so our team can help you finish. We keep nothing else you typed. When you are signed in and start a form, we keep the contact of your account in the same way. In the app we keep it only when you are signed in and have marketing messages on. You may get one email with a link to finish, and it has a one-click unsubscribe. Choose "essential" in the cookie notice, or turn on Global Privacy Control in your browser, and we keep nothing until you press send. We delete it after 180 days unless we change that time.</p>
      <h2>Your number on photos and calendars</h2><p>We may ask for your mobile number when you open more photos or a full calendar. You can press "Skip for now" when it is offered, or sign in. We use the number to call or text you about what you looked at, and send offers by text only if you tick that box. One cookie (kit_box) remembers for 90 days that you answered; it does not hold your number.</p>
      <h2>Visit data</h2><p>We count page views with our own first-party beacon. It sets no cookie and uses no outside analytics service. If you choose "all" in the cookie notice, Lens also keeps where you click and how far you read on our public pages, with the page text masked and nothing you type, and a signed-in person keeps clicks only. It is kept for a short time (30 days unless we change it) and then deleted. Choose "essential" and none of this is kept. For our staff's visitor map we keep the town and a point about 1 km wide for each visit, for 8 days, and never your address. Visitors are told apart by a salted code that changes every day and cannot be turned back into an address.</p>
      <h2>Your town</h2><p>When you choose a town or tap "Use my location", one cookie (ajar_near) keeps that town, or a point about 1 km wide, on your device for a year, so the items near you come first. Choose another town at any time; we do not add it to your account.</p>
      <h2>Who sees what</h2><p>Renters and listers see each other's first name only. Phone numbers, emails and exact addresses are seen by our team, and shared with the other side only as needed for a confirmed rental. We do not sell personal information.</p>
      <h2>Service providers</h2><p>We use providers to host the site, send email and texts, and process payments. Card details go straight to our payment processor and never reach Ajar; we see the card brand and its last four digits. Listers who withdraw their balance give their identity and bank details to the payment processor, not to us. Every provider handles data only to give us the service.</p>
      <h2>Marketing messages</h2><p>If you give us an email we may send Ajar news and offers. Every marketing email has a one-click unsubscribe, and unsubscribing takes effect at once. Emails about your account or a rental are sent either way. A text that says STOP ends marketing texts.</p>
      <h2>Phone calls and texts</h2><p>Calls and texts to our number are answered by our team and logged with your number so the next person has the history.</p>
      <h2>Chat with us</h2><p>The words you send in our chat are read by AI services run by Cloudflare and Anthropic to write answers. The phone app asks you before your first words are sent.</p>
      <h2>Phone alerts and app errors</h2><p>When you turn on alerts, we keep a token that reaches your phone, and use it to send your alerts through Google Firebase. When the app hits an error, it sends us the error, the screen, the app version and the phone system, with contact details masked.</p>
      <h2>Voice in the app</h2><p>When you press &quot;Speak instead of typing&quot; or &quot;Fill by voice&quot;, the recording goes through our server to Cloudflare, whose speech service turns it into words. We do not keep the recording.</p>
      <h2>Your choices</h2><p>You can see and change your details in your account, ask for a copy, or ask us to delete your account. Some records are kept as the law requires.</p>
      <h2>Contact</h2><p>Privacy questions go to the team through the <Link href="/contact">contact page</Link>. Ajar is run by {owner}.</p>
    </Page>
  );
}
