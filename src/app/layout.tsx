import { StaleGuard } from '@almash/kit/client-error/StaleGuard';
import { ReportErrors } from '@/lib/client-error/ReportErrors';
import type { Metadata, Viewport } from 'next';
import '@almash/kit/ui/tokens.css';
import '@almash/kit/ui/pill.css';
import '@almash/kit/ready/ready.css';
import '@almash/kit/fx/motion.css';
import '@almash/kit/ui/date-field.css';
import './ajar.css';
import '@almash/kit/site-menu/site-menu.css';
import '@almash/kit/ui/button-motion.css';
import '@almash/kit/select/select.css';
import '@almash/kit/chat/chat.css';
import '@almash/kit/ui/float.css';
import { headers } from 'next/headers';
import { SITE } from '@/lib/site-seo';
import { SHELL_MARK_SCRIPT } from '@/lib/native/shell';
import { ButtonMotion } from '@almash/kit/ui/button-motion';
import { SelectSearch } from '@almash/kit/select';
import { Amounts } from '@almash/kit/forms/amounts';
import { AppShellMount } from '@/features/app-shell/AppShellMount';
import { DomGuard } from '@/lib/client-error/DomGuard'
import { searchVerification } from '@almash/kit/src/seo/verification.ts'
import { currentStore, storeHost } from '@/server/store';

const OWN: Metadata = {
  metadataBase: new URL(SITE.origin), verification: searchVerification(process.env),
  title: { default: 'Ajar: rent anything from people nearby', template: '%s' },
  description: 'Ajar is a peer-to-peer marketplace to rent tools, cameras, camping gear, party supplies and more from people near you in the Greater Toronto Area.',
  applicationName: 'Ajar', icons: { icon: '/brand/icon.svg' }
};
// a white-label store names itself and uses its own logo; nothing of Ajar is in its head
export async function generateMetadata(): Promise<Metadata> {
  if (!(await storeHost())) return OWN;
  const s = await currentStore();
  if (!s) return { title: 'Not found', robots: { index: false, follow: false } };
  return { metadataBase: new URL(s.origin), title: { default: s.name, template: '%s' }, description: (s.tagline || `Rent from ${s.name}.`).slice(0, 160), applicationName: s.name, ...(s.logo ? { icons: { icon: `/media/${s.logo}` } } : {}) };
}
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#12322B' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  if (await storeHost()) return (
    <html lang="en-CA">
      <head><DomGuard /></head>
      <body><StaleGuard /><ReportErrors /><a className="skip" href="#main">Skip to the content</a>{children}<ButtonMotion /><SelectSearch /><Amounts /></body>
    </html>
  );
  return (
    <html lang="en-CA">
      <head><link rel="preload" href="/fonts/outfit-latin.woff2" as="font" type="font/woff2" crossOrigin="anonymous" /><DomGuard />{/* inside the store app: mark <html> before the first paint, so web-only parts never flash */}
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: SHELL_MARK_SCRIPT }} /></head>
      <body>
        <StaleGuard /><ReportErrors />
        <a className="skip" href="#main">Skip to the content</a>
        {children}
        <ButtonMotion /><SelectSearch /><Amounts />
        <AppShellMount />
      </body>
    </html>
  );
}
